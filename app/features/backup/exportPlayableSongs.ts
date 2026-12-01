import { readJsonBody } from "@/libs/errorText"
import { downloadBlob, openArchiveFile } from "./downloadBlob"
import { tarEntryHeaders, tarEntryPadding } from "./tarClient"

type ExportPage = {
  files: { id: number; names: string[] }[]
  nextAfter: number | null
}

type SongExportResult = { downloaded: number; skipped: number }
export type SongExportProgress = SongExportResult & { total: number | null }

async function downloadSong(url: string) {
  try {
    const response = await fetch(url, { cache: "no-store" })
    return response.ok ? await response.blob() : null
  } catch {
    return null
  }
}

async function songUrls(ids: number[]) {
  const response = await fetch("/api/backup/songs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  })
  const { files } = await readJsonBody<{ files: { id: number; url: string }[] }>(response, "Get song files")
  return new Map(files.map(file => [file.id, file.url]))
}

async function* songArchive(progress: (current: SongExportProgress) => void) {
  let after: number | null = 0
  let downloaded = 0
  let skipped = 0
  const pages: ExportPage["files"][] = []
  let total = 0
  progress({ downloaded, skipped, total: null })

  while (after !== null) {
    const response = await fetch(`/api/backup/songs?after=${after}&inventory=1`)
    const page = await readJsonBody<ExportPage>(response, "Prepare song export")
    if (page.nextAfter !== null && (!Number.isSafeInteger(page.nextAfter) || page.nextAfter <= after)) {
      throw new Error("The song export stopped because the next page was invalid.")
    }
    pages.push(page.files)
    total += page.files.length
    after = page.nextAfter
  }

  progress({ downloaded, skipped, total })
  for (const page of pages) {
    if (!page.length) continue
    const urls = await songUrls(page.map(song => song.id))
    for (const { id, names } of page) {
      // Keep one song in memory so the TAR header can use its actual size.
      const url = urls.get(id)
      let blob = url ? await downloadSong(url) : null
      if (url && !blob?.size) {
        const refreshed = await songUrls([id]).catch(() => null)
        const freshUrl = refreshed?.get(id)
        if (freshUrl) blob = await downloadSong(freshUrl)
      }
      if (blob?.size) {
        for (const name of names) {
          yield* tarEntryHeaders(name, blob.size)
          const reader = blob.stream().getReader()
          try {
            while (true) {
              const { value, done } = await reader.read()
              if (done) break
              yield value
            }
          } finally {
            reader.releaseLock()
          }
          yield new Uint8Array(tarEntryPadding(blob.size))
        }
        downloaded++
      } else {
        skipped++
      }
      progress({ downloaded, skipped, total })
    }
  }

  if (!downloaded) throw new Error(skipped ? "The available audio files could not be downloaded." : "There are no available songs to export.")
  yield new Uint8Array(1024)
  return { downloaded, skipped }
}

export async function exportPlayableSongs(onProgress: (progress: SongExportProgress) => void) {
  const fileName = `playable-songs-${new Date().toISOString().slice(0, 10)}.tar.gz`
  const target = await openArchiveFile(fileName, "Compressed song archive", ".tar.gz", "application/gzip")

  const chunks = songArchive(onProgress)
  let result: SongExportResult = { downloaded: 0, skipped: 0 }
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await chunks.next()
      if (chunk.done) {
        result = chunk.value
        controller.close()
      } else {
        controller.enqueue(chunk.value)
      }
    },
    async cancel() { await chunks.return(result) },
  }).pipeThrough(new CompressionStream("gzip"))

  if (target) await stream.pipeTo(target)
  else downloadBlob(await new Response(stream).blob(), fileName)
  return result
}
