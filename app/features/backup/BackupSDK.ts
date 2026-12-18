import { BACKUP_FILE_BATCH_SIZE, BACKUP_ROW_BATCH_SIZE, BACKUP_TABLES, getBackupContentType, isBackupBucket, type BackupFileRef, type BackupTableConfig } from "./backupConfig"
import { addTarEntry, finalizeTar, parseTar } from "./tarClient"
import { toCsv, parseCsv } from "./csvClient"
import { errorText, httpErrorMessage, readHttpError, readJsonBody } from "@/libs/errorText"

/**
 * Gzip a buffer in the browser using the built-in CompressionStream Web API (zero deps).
 * Output is a standard gzip stream, so the server's Node `gunzipBuffer` decompresses it
 * identically — the archive format is byte-compatible with server-built archives.
 */
async function gzipBufferClient(input: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("gzip")
  const stream = new Response(input).body!.pipeThrough(cs)
  const compressed = await new Response(stream).arrayBuffer()
  return new Uint8Array(compressed)
}

/**
 * Decompress a gzip buffer in the browser using the built-in DecompressionStream Web API (zero
 * deps). The counterpart to gzipBufferClient — reads .tar.gz archives client-side so archive
 * bytes never reach a server function (see dev_readme-backup.md for why).
 */
async function gunzipBufferClient(input: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("gzip")
  const stream = new Response(input).body!.pipeThrough(ds)
  const decompressed = await new Response(stream).arrayBuffer()
  return new Uint8Array(decompressed)
}

function backupInputError(message: string, cause: unknown) {
  const error = new Error(message + errorText(cause))
  if (error.stack && cause instanceof Error && cause.stack) error.stack += `\nCaused by: ${cause.stack}`
  return error
}

async function readBackupTarBytes(file: File) {
  try {
    return await gunzipBufferClient(new Uint8Array(await file.arrayBuffer()))
  } catch (error) {
    throw backupInputError(`${file.name} is not a valid .tar.gz archive: `, error)
  }
}

/**
 * Upload a file/chunk to a Supabase signed upload URL with real progress events, using the same
 * multipart shape as the Supabase SDK's `uploadToSignedUrl` (a `cacheControl` field + the body
 * appended under an empty-string key) — but via XHR so we get `upload.onprogress` instead of a
 * single opaque await with no feedback until the whole upload finishes. `x-upsert: true` mirrors
 * the SDK and lets a re-import overwrite an existing object. The stored content type comes from the
 * Blob's own `type`, so callers pass a correctly-typed Blob.
 */
function uploadToSignedUrlWithProgress(
  signedUrl: string,
  body: Blob,
  onProgress: (loaded: number, total: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("PUT", signedUrl)
    xhr.setRequestHeader("x-upsert", "true")
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) onProgress(e.loaded, e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve()
      } else {
        // Supabase's error body is JSON (e.g. {"statusCode":"413","error":"...","message":"..."}) —
        // parse it for a human-readable message instead of dumping the raw JSON string to the user.
        reject(new Error(httpErrorMessage({
          action: "Signed storage upload",
          status: xhr.status,
          statusText: xhr.statusText,
          url: xhr.responseURL,
          bodyText: xhr.responseText,
          contentType: xhr.getResponseHeader("content-type") ?? "",
        })))
      }
    }
    xhr.onerror = () => reject(new Error("Signed storage upload failed before a response arrived."))
    const formData = new FormData()
    formData.append("cacheControl", "3600")
    formData.append("", body)
    xhr.send(formData)
  })
}


// How many storage files to download from Supabase at once. The browser fetches directly from the
// public CDN, so there is no Vercel timeout to respect — this is purely a throughput/politeness knob.
const DOWNLOAD_CONCURRENCY = 5

/**
 * Export the user's table rows only (no storage files) as one .tar.gz containing a .csv per
 * table. Kept separate from file export so a table-only backup never has to touch Storage or
 * wait on file downloads — see dev_readme-backup.md for why tables and files are split.
 */
export async function exportTables(onProgress: (done: number, total: number) => void): Promise<{ fileName: string; blob: Blob }> {
  const rowsRes = await fetch("/api/backup/rows")
  const { tables } = await readJsonBody<{ tables: Record<string, Record<string, unknown>[]> }>(rowsRes, "Fetch table rows")

  const tarChunks: Buffer[] = []
  let done = 0
  onProgress(done, BACKUP_TABLES.length)

  for (const table of BACKUP_TABLES) {
    const csv = toCsv(tables[table.name] ?? [])
    addTarEntry(tarChunks, `${table.name}.csv`, Buffer.from(csv, "utf8"))
    done++
    onProgress(done, BACKUP_TABLES.length)
  }

  const tarBuf = finalizeTar(tarChunks)
  const gz = await gzipBufferClient(new Uint8Array(tarBuf))
  const date = new Date().toISOString().slice(0, 10)
  const fileName = `19_backup-tables-${date}.tar.gz`
  const blob = new Blob([gz], { type: "application/gzip" })

  return { fileName, blob }
}

export interface TablesImportResult {
  tables: { table: string; rows: number; skipped: number }[]
}

/** True for a .tar.gz / .gz archive (by extension), false for a loose .csv file. */
function isArchiveFile(file: File): boolean {
  return file.name.endsWith(".tar.gz") || file.name.endsWith(".gz") || file.name.endsWith(".tgz")
}

/**
 * Collect `<table>.csv` text keyed by table name from one input file — either a .tar.gz archive
 * (decompressed + parsed in the browser) or a single loose .csv (whose table is read from its
 * filename). Archive bytes never reach a server function.
 */
async function readCsvEntries(file: File): Promise<Record<string, string>> {
  if (!isArchiveFile(file)) {
    const table = file.name.replace(/\.csv$/i, "")
    return { [table]: await file.text() }
  }

  const tarBytes = await readBackupTarBytes(file)
  const entries = parseTar(Buffer.from(tarBytes))
  const csvEntries: Record<string, string> = Object.create(null)

  for (const [name, buf] of Array.from(entries)) {
    if (name.endsWith(".csv")) csvEntries[name.replace(/\.csv$/i, "")] = buf.toString("utf8")
  }

  return csvEntries
}

/**
 * CSV stores every cell as text. On export a `text[]` column comes back a JS array and a jsonb /
 * jsonb[] column comes back an object/array, both of which toCsv writes as JSON. Here we reverse
 * that per the table's config so each row matches the column's Postgres type before upsert:
 *   numericColumns → number, arrayColumns (text[]) → string[].
 * Everything else stays a string (PostgREST coerces timestamp/uuid/enum/bool from text). A null cell
 * stays null. A bad JSON cell throws with the table/column/row so the failure is legible (rule 15).
 */
function coerceRowsForImport(config: BackupTableConfig, rows: Record<string, string | null>[]): Record<string, unknown>[] {
  const parseJsonColumns = new Set(config.arrayColumns)
  const numericColumns = new Set(config.numericColumns)

  return rows.map((row, rowIndex) => {
    const coerced: Record<string, unknown> = { ...row }

    for (const [column, value] of Object.entries(row)) {
      if (value === null) continue

      if (numericColumns.has(column)) {
        coerced[column] = value === "" ? null : Number(value)
      } else if (parseJsonColumns.has(column)) {
        try {
          coerced[column] = JSON.parse(value)
        } catch (error: unknown) {
          throw backupInputError(`${config.name}.csv row ${rowIndex + 1}, column "${column}": not valid JSON — `, error)
        }
      }
    }

    return coerced
  })
}

/**
 * Import table rows from CSV files — either .tar.gz archives (from exportTables) or loose .csv
 * files. Multiple inputs are merged; a partial set is fine (only the tables present are imported).
 * Rows are parsed in the browser and POSTed to /api/backup/rows in ≤500-row batches, in FK-safe
 * order (BACKUP_TABLES). The server upserts on each table's primary key and returns real counts.
 */
export async function importTables(
  files: File[],
  onProgress: (done: number, total: number, label: string) => void,
): Promise<TablesImportResult> {
  // Gather CSV text per table across all inputs (later files override earlier ones for a table).
  const csvByTable: Record<string, string> = Object.create(null)

  for (const file of files) {
    const entries = await readCsvEntries(file)
    Object.assign(csvByTable, entries)
  }

  const tablesToImport = BACKUP_TABLES.filter(table => csvByTable[table.name] !== undefined)

  if (tablesToImport.length === 0) {
    const example = BACKUP_TABLES[0]?.name ?? "table"
    throw new Error(`No table CSV files found — expected files like ${example}.csv, either loose or inside a .tar.gz archive.`)
  }

  const results: TablesImportResult = { tables: [] }
  let done = 0
  onProgress(done, tablesToImport.length, "Restoring tables…")

  for (const table of tablesToImport) {
    onProgress(done, tablesToImport.length, `Restoring ${table.name}…`)

    let rows: Record<string, unknown>[]

    try {
      rows = coerceRowsForImport(table, parseCsv(csvByTable[table.name]))
    } catch (error: unknown) {
      throw backupInputError(`Failed to parse ${table.name}.csv: `, error)
    }

    let importedRows = 0
    let skippedRows = 0

    for (let start = 0; start < rows.length; start += BACKUP_ROW_BATCH_SIZE) {
      const batch = rows.slice(start, start + BACKUP_ROW_BATCH_SIZE)
      const res = await fetch("/api/backup/rows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table: table.name, rows: batch }),
      })
      const { rows: rowsUpserted, skipped } = await readJsonBody<{ rows: number; skipped?: number }>(res, `Import ${table.name}`)
      importedRows += rowsUpserted
      skippedRows += skipped ?? 0
    }

    results.tables.push({ table: table.name, rows: importedRows, skipped: skippedRows })
    done++
    onProgress(done, tablesToImport.length, `Restored ${table.name}`)
  }

  return results
}

/**
 * Export the user's storage files only (song audio + optionally cover images) as one .tar.gz,
 * entirely in the browser: fetch the file list from the server, download each file directly from
 * Supabase's public CDN, and pack them locally. The app server never touches Storage bytes, so
 * there is no 60s function timeout regardless of library size. Kept separate from table export so
 * a files backup never has to fetch or pack table rows. `includeImages` is applied client-side —
 * the server's file list is the same regardless, so a re-export with the box checked never needs
 * a second request.
 */
export async function exportFiles(
  includeImages: boolean,
  onProgress: (done: number, total: number) => void,
): Promise<{ fileName: string; blob: Blob }> {
  const filesRes = await fetch(`/api/backup/files`)
  const { files: allFiles } = await readJsonBody<{ files: BackupFileRef[] }>(filesRes, "Fetch file list")
  const files = includeImages ? allFiles : allFiles.filter(file => file.bucket !== "images")

  let done = 0
  onProgress(done, files.length)

  // Download storage files directly from Supabase (small concurrency pool). Results are collected
  // then packed in original order so the archive layout is stable.
  const packed: Array<{ file: BackupFileRef; buf: Buffer | null }> = new Array(files.length)
  let nextIndex = 0

  async function worker() {
    while (nextIndex < files.length) {
      const index = nextIndex++
      const file = files[index]
      const url = file.downloadUrl
      if (!url) throw new Error(`Backup file ${file.bucket}/${file.path} has no download URL.`)
      const res = await fetch(url)
      if (!res.ok) throw new Error(await readHttpError(res, `Backup file ${file.bucket}/${file.path}`))
      const buf = Buffer.from(await res.arrayBuffer())
      packed[index] = { file, buf }
      done++
      onProgress(done, files.length)
    }
  }

  await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, files.length || 1) }, worker))

  const tarChunks: Buffer[] = []
  const contentTypes: Record<string, string> = {}

  for (const { file, buf } of packed) {
    if (!buf) continue
    addTarEntry(tarChunks, `storage/${file.bucket}/${file.path}`, buf)
    contentTypes[`${file.bucket}/${file.path}`] = file.contentType
  }

  addTarEntry(tarChunks, "storage-content-types.json", Buffer.from(JSON.stringify(contentTypes), "utf8"))

  const tarBuf = finalizeTar(tarChunks)
  const gz = await gzipBufferClient(new Uint8Array(tarBuf))
  const date = new Date().toISOString().slice(0, 10)
  const fileName = `19_backup-files-${date}.tar.gz`
  const blob = new Blob([gz], { type: "application/gzip" })

  return { fileName, blob }
}

export interface FilesImportResult {
  buckets: { bucket: string; files: number; failed: number }[]
  failure?: string
}

type ArchiveFile = { bucket: string; path: string; bytes: Uint8Array; contentType: string }
type UploadTarget =
  | { bucket: string; path: string; signedUrl: string }
  | { bucket: string; path: string; skipped: true; reason: string }

/**
 * Import storage files from a .tar.gz archive — entirely client-side. The browser decompresses and
 * parses the archive locally (no server ever sees the archive bytes, which is what avoids the Vercel
 * out-of-memory / 60s ceilings — see dev_readme-backup.md's Failed iteration #9), asks the server
 * for a signed upload URL per file (issued only for paths the user owns), then PUTs each file's bytes
 * straight to Supabase Storage. Backward-compatible with old combined archives: non-storage entries
 * (table .json / .csv) are simply ignored.
 */
export async function importFiles(
  file: File,
  onProgress: (done: number, total: number, label: string) => void,
): Promise<FilesImportResult> {
  onProgress(0, 0, "Reading archive…")

  const tarBytes = await readBackupTarBytes(file)
  const entries = parseTar(Buffer.from(tarBytes))

  // Collect every storage/<bucket>/<path> entry, keeping its raw bytes in browser memory only.
  const archiveFiles: ArchiveFile[] = []

  for (const [name, buf] of Array.from(entries)) {
    if (!name.startsWith("storage/")) continue
    const withoutPrefix = name.slice("storage/".length)
    const slashIndex = withoutPrefix.indexOf("/")
    if (slashIndex === -1) continue
    const bucket = withoutPrefix.slice(0, slashIndex)
    const path = withoutPrefix.slice(slashIndex + 1)

    archiveFiles.push({
      bucket,
      path,
      bytes: new Uint8Array(buf),
      contentType: (isBackupBucket(bucket) && getBackupContentType(bucket, path)) || "application/octet-stream",
    })
  }

  if (archiveFiles.length === 0) {
    throw new Error("No storage files found in the archive — expected storage/songs/… or storage/images/… entries.")
  }

  const byPath = new Map(archiveFiles.map(archiveFile => [`${archiveFile.bucket}/${archiveFile.path}`, archiveFile]))
  const bucketStats: Record<string, { files: number; failed: number }> = {}
  const firstErrorByBucket: Record<string, string> = {}
  let firstSkipReason = ""
  let done = 0

  const bumpStat = (bucket: string, key: "files" | "failed") => {
    if (!bucketStats[bucket]) bucketStats[bucket] = { files: 0, failed: 0 }
    bucketStats[bucket][key]++
  }

  for (let start = 0; start < archiveFiles.length; start += BACKUP_FILE_BATCH_SIZE) {
    const batch = archiveFiles.slice(start, start + BACKUP_FILE_BATCH_SIZE)

    const res = await fetch("/api/backup/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: batch.map(archiveFile => ({ bucket: archiveFile.bucket, path: archiveFile.path })) }),
    })
    const { results } = await readJsonBody<{ results: UploadTarget[] }>(res, "Prepare file upload")

    for (const uploadItem of results) {
      const archiveFile = byPath.get(`${uploadItem.bucket}/${uploadItem.path}`)
      done++

      if ("skipped" in uploadItem) {
        bumpStat(uploadItem.bucket, "failed")
        if (!firstSkipReason) firstSkipReason = `${uploadItem.bucket}/${uploadItem.path}: ${uploadItem.reason}`
        continue
      }

      if (!archiveFile) {
        bumpStat(uploadItem.bucket, "failed")
        continue
      }

      onProgress(done, archiveFiles.length, `Uploading ${uploadItem.bucket}/${uploadItem.path.split("/").pop()}…`)
      const uploadBlob = new Blob([archiveFile.bytes], { type: archiveFile.contentType })

      try {
        await uploadToSignedUrlWithProgress(uploadItem.signedUrl, uploadBlob, () => {})
        bumpStat(uploadItem.bucket, "files")
      } catch (error: unknown) {
        bumpStat(uploadItem.bucket, "failed")
        if (!firstErrorByBucket[uploadItem.bucket]) firstErrorByBucket[uploadItem.bucket] = errorText(error)
      }
    }
  }

  // Surface a real error only if EVERY file failed — a partial success still returns counts so the
  // user sees what landed and what didn't, rather than a blanket failure.
  const totalUploaded = Object.values(bucketStats).reduce((sum, stat) => sum + stat.files, 0)
  const failure = Object.values(firstErrorByBucket)[0] || firstSkipReason

  if (totalUploaded === 0) {
    throw new Error(failure || "No files were uploaded — every path was skipped (import tables first so the files are recognized as yours).")
  }

  return {
    buckets: Object.entries(bucketStats).map(([bucket, stat]) => ({ bucket, ...stat })),
    failure: failure || undefined,
  }
}
