import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import { mkdir, readdir, realpath, rm, stat, statfs, truncate, unlink, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { isAbsolute, join } from "node:path"
import { Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { archiveKeys, readArchive, writeArchive } from "./archive.mjs"
import { loadStack, packVolume, readJson, unpackVolume, writeJson } from "./stack.mjs"

const hour = 60 * 60 * 1000
const retention = 24 * hour
const maxChunk = 8 * 1024 * 1024
const diskMargin = 256 * 1024 * 1024
const terminal = new Set(["ready", "restored", "failed"])
const resumable = new Set(["uploading", "review"])
const recoveryOwner = "host-operator"
const secret = process.env.SITE_BACKUP_WORKER_TOKEN
if (!secret || secret.length < 32) throw new Error("Set a strong SITE_BACKUP_WORKER_TOKEN.")
const keys = archiveKeys(process.env.SITE_BACKUP_KEY)
const config = await readJson(process.env.SITE_BACKUP_CONFIG ?? "/etc/jokik-site-backup.json")
const privatePath = /(?:^|\/)\.env\.local(?:[./]|$)/

if (!isAbsolute(config.spool ?? "") || privatePath.test(config.spool) || !isAbsolute(config.composeFile ?? "") || privatePath.test(config.composeFile)) {
  throw new Error("Use dedicated absolute paths for the backup spool and Compose source.")
}

const composeSource = await realpath(config.composeFile)
if (privatePath.test(composeSource)) throw new Error("Use the dedicated Supabase Compose source.")
config.composeFile = composeSource
const sizeLimit = config.maxArchiveBytes
if (!Number.isSafeInteger(sizeLimit) || sizeLimit <= maxChunk) throw new Error("Set maxArchiveBytes above 8 MiB.")
await mkdir(config.spool, { recursive: true, mode: 0o700 })
const spool = await realpath(config.spool)
if (privatePath.test(spool)) throw new Error("Use a dedicated backup spool.")
const jobsPath = join(spool, "jobs")
await mkdir(jobsPath, { recursive: true, mode: 0o700 })
const stack = loadStack(config, spool, process.env.SUPABASE_SERVICE_ROLE_KEY)
await writeFile(stack.overridePath, "{}", { flag: "wx", mode: 0o600 }).catch(error => {
  if (error.code !== "EEXIST") throw error
})

const journalPath = join(spool, "maintenance.json")
const rollbackPath = join(spool, "rollback.json")
let maintenance = await readJson(journalPath, null)
const jobs = new Map()
const uploading = new Set()
let creatingJob = false

const digest = value => createHash("sha256").update(value).digest()
const matches = (value, hash) => typeof value === "string" && /^[a-f0-9]{64}$/.test(hash ?? "") && timingSafeEqual(digest(value), Buffer.from(hash, "hex"))
const privateHeaders = { "Cache-Control": "private, no-store" }
const jobDir = job => join(jobsPath, job.id)
const artifactPath = job => join(jobDir(job), "snapshot.musicbackup")

async function update(job, fields) {
  Object.assign(job, fields, { updatedAt: Date.now() })
  await writeJson(join(jobDir(job), "job.json"), job)
}

async function availableBytes(path) {
  const { bavail, bsize } = await statfs(path)
  return bavail * bsize
}

async function clean(path) {
  await rm(path, { recursive: true, force: true })
}

async function reserve(path, bytes) {
  if (await availableBytes(path) < bytes + diskMargin) throw new Error("The backup server does not have enough free disk space.")
}

function progress(job, total) {
  job.completed = 0
  job.total = total
  return count => { job.completed += count }
}

async function journal(record) {
  await writeJson(journalPath, record)
  maintenance = record
}

async function endMaintenance() {
  await unlink(journalPath)
  maintenance = null
}

async function rollback(record) {
  if (record.kind !== "export") {
    await stack.stop(record.running)
    await writeJson(stack.overridePath, record.previous)
  }

  await stack.start(record.running)
  await endMaintenance()
}

async function prune() {
  for (const job of jobs.values()) {
    if ((!terminal.has(job.stage) && !resumable.has(job.stage)) || uploading.has(job.id) || Date.now() - job.updatedAt < retention) continue
    jobs.delete(job.id)
    if (job.stage === "review") await stack.removeVolumes(job.staged)
    await clean(jobDir(job))
  }
}

for (const id of await readdir(jobsPath)) {
  if (!/^[\da-f-]{36}$/.test(id)) continue
  const job = await readJson(join(jobsPath, id, "job.json"), null)
  if (job?.id === id) jobs.set(id, job)
}

await (async () => {
  if (maintenance) {
    if (jobs.get(maintenance.jobId)?.stage === "restored") await endMaintenance()
    else await rollback(maintenance)
  }

  for (const job of jobs.values()) {
    if (job.stage === "uploading") await truncate(artifactPath(job), job.completed)

    if (!terminal.has(job.stage) && !resumable.has(job.stage)) {
      await stack.removeVolumes(job.staged ?? [])
      await update(job, { stage: "failed", error: "The backup service restarted. Start this operation again." })
      await clearJobFiles(job)
    }
  }
})()

async function clearJobFiles(job) {
  for (const entry of await readdir(jobDir(job))) {
    if (entry !== "job.json") await clean(join(jobDir(job), entry))
  }
}

async function fail(job, error) {
  const messages = {
    ENOSPC: "The backup server ran out of disk space.",
    EACCES: "The backup worker cannot access the configured data volumes or its work directory.",
    EPERM: "The backup worker cannot access the configured data volumes or its work directory.",
  }

  const message = error?.code ? messages[error.code] ?? "A backup input or output file could not be accessed." : error?.message
  await update(job, { stage: "failed", error: message || "The backup operation failed." })

  if (maintenance?.jobId !== job.id) {
    await stack.removeVolumes(job.staged ?? [])
    await clearJobFiles(job)
  }
}

async function capture(job) {
  await update(job, { stage: "preparing", completed: 0, total: null })
  const mounts = await stack.mounts()
  const estimate = (await Promise.all(mounts.map(mount => stack.volumeSize(mount.source)))).reduce((sum, size) => sum + size, 0)
  await reserve(spool, estimate * 2)
  const running = await stack.running()
  if (!mounts.every(mount => running.includes(mount.service))) throw new Error("Start all configured database and storage services before backing up.")
  const record = { kind: "export", jobId: job.id, running }
  const parts = []
  const paths = []
  await journal(record)

  try {
    await stack.stop(running)
    await stack.checkShutdown(mounts)
    const sizes = await Promise.all(mounts.map(mount => stack.volumeSize(mount.source)))
    await update(job, { stage: "capturing" })
    const onBytes = progress(job, sizes.reduce((sum, size) => sum + size, 0))

    for (const [index, mount] of mounts.entries()) {
      const path = join(jobDir(job), `${mount.key}.tar.gz`)
      const part = await packVolume(mount.source, path, onBytes)
      parts.push({ key: mount.key, image: mount.image, rawSize: sizes[index], ...part })
      paths.push(path)
    }
  } finally {
    await rollback(record)
  }

  await update(job, { stage: "packaging" })
  const total = parts.reduce((sum, part) => sum + part.size, 0)
  if (total + 65536 > sizeLimit) throw new Error("The snapshot exceeds the configured archive size limit.")
  await reserve(spool, total)
  const createdAt = new Date().toISOString()
  await writeArchive(artifactPath(job), { version: 1, createdAt, parts }, paths, keys, progress(job, total))
  for (const path of paths) await unlink(path)
  const size = (await stat(artifactPath(job))).size
  await update(job, { stage: "ready", createdAt, size, completed: size, total: size })
}

async function stage(job) {
  await update(job, { stage: "validating" })
  await reserve(spool, job.size)
  const clearPath = join(jobDir(job), "payload")
  const reader = await readArchive(artifactPath(job), clearPath, keys, sizeLimit, progress(job, job.size))
  const { manifest } = reader
  const mounts = await stack.mounts()

  if (manifest.version !== 1 || typeof manifest.createdAt !== "string" || !Number.isFinite(Date.parse(manifest.createdAt)) || !Array.isArray(manifest.parts) || manifest.parts.length !== mounts.length) {
    throw new Error("This backup format or volume layout is incompatible with the destination.")
  }

  for (const [index, part] of manifest.parts.entries()) {
    const mount = mounts[index]

    if (part.key !== mount.key || part.image !== mount.image || !Number.isSafeInteger(part.size) || part.size <= 0 || !Number.isSafeInteger(part.rawSize) || part.rawSize < 0 || !/^[a-f0-9]{64}$/.test(part.sha256)) {
      throw new Error("The backup needs a destination with matching Supabase and storage images and volume layout.")
    }
  }

  const total = manifest.parts.reduce((sum, part) => sum + part.size, 0)
  if (reader.start + total !== reader.size) throw new Error("The archive volume sizes do not match its manifest.")
  const staged = await stack.newVolumes(job.id)
  await update(job, { stage: "staging", staged })
  const onBytes = progress(job, total)
  const rawSize = manifest.parts.reduce((sum, part) => sum + part.rawSize, 0)
  let start = reader.start

  for (const [index, part] of manifest.parts.entries()) {
    await reserve(staged[index].source, rawSize - manifest.parts.slice(0, index).reduce((sum, entry) => sum + entry.rawSize, 0))
    await unpackVolume(clearPath, staged[index].source, start, part, onBytes)
    start += part.size
  }

  await stack.checkShutdown(mounts.map(mount => ({ ...mount, source: staged.find(entry => entry.key === mount.key).source })))
  await unlink(clearPath)
  await unlink(artifactPath(job))
  await update(job, { stage: "review", createdAt: manifest.createdAt, destination: config.destination, completed: total, total })
}

async function activate(job) {
  const running = await stack.running()
  const configured = await stack.mounts()
  if (!configured.every(mount => running.includes(mount.service))) throw new Error("Start the destination services before restoring.")
  const previous = await readJson(stack.overridePath)
  const record = { kind: "restore", jobId: job.id, previous, running }
  await jobPhase(job, "activating")
  await journal(record)

  try {
    await stack.stop(running)
    await stack.checkShutdown(configured)
    await writeJson(stack.overridePath, stack.override(job.staged))
    await stack.start(running)
    await jobPhase(job, "checking")
    await stack.health()
    await writeJson(rollbackPath, { override: previous, capturedAt: new Date().toISOString() })
  } catch (error) {
    await jobPhase(job, "rolling_back")
    await rollback(record)
    throw new Error(`The restore was rolled back. ${error.message}`)
  }

  await update(job, { stage: "restored", staged: [], completed: 1, total: 1 })
  await endMaintenance()
}

const jobPhase = (job, stage) => update(job, { stage, completed: 0, total: null })

function json(res, status, value) {
  res.writeHead(status, { ...privateHeaders, "Content-Type": "application/json" })
  res.end(JSON.stringify(value))
}

function snapshot(job) {
  const { id, kind, stage, completed, total, error, createdAt, destination, size } = job
  if (stage === "restored" && maintenance?.jobId === id) return { id, kind, stage: "checking", completed: 0, total: null, createdAt, destination, size }
  return { id, kind, stage, completed, total, error, createdAt, destination, size }
}

async function bodyJson(req) {
  const chunks = []
  let size = 0

  for await (const chunk of req) {
    size += chunk.length
    if (size > 4096) throw new Error("The backup request is too large.")
    chunks.push(chunk)
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8"))
}

async function createJob(req, res, owner) {
  if (maintenance || creatingJob) return json(res, 409, { error: "A site backup or restore is already in progress." })
  creatingJob = true

  try {
    await prune()
    if (Array.from(jobs.values()).some(job => !terminal.has(job.stage))) return json(res, 409, { error: "A site backup or restore is already in progress." })
    const { kind, size } = await bodyJson(req)
    if (kind !== "export" && kind !== "import") return json(res, 400, { error: "Choose backup or restore." })
    if (kind === "import" && (!Number.isSafeInteger(size) || size <= 0 || size > sizeLimit)) return json(res, 400, { error: "The archive exceeds the configured size limit or is empty." })
    if (kind === "import") await reserve(spool, 2 * size)
    const id = randomUUID()
    const statusToken = randomBytes(32).toString("base64url")
    const job = { id, owner, tokenHash: digest(statusToken).toString("hex"), kind, size, completed: 0, total: kind === "import" ? size : null }
    await mkdir(jobDir(job), { mode: 0o700 })
    if (kind === "import") await writeFile(artifactPath(job), "", { flag: "wx", mode: 0o600 })
    await update(job, { stage: kind === "export" ? "preparing" : "uploading" })
    jobs.set(id, job)
    json(res, 201, { job: snapshot(job), statusToken })
    if (kind === "export") void capture(job).catch(error => fail(job, error)).catch(reportError)
  } finally {
    creatingJob = false
  }
}

async function upload(req, res, job) {
  const offset = Number(req.headers["x-backup-offset"])
  const bytes = Number(req.headers["x-backup-length"])
  if (job.stage !== "uploading" || offset !== job.completed || uploading.has(job.id)) return json(res, 409, { job: snapshot(job), error: "The upload offset changed." })
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > maxChunk || offset + bytes > job.size) return json(res, 400, { error: "Invalid backup chunk size." })
  uploading.add(job.id)

  try {
    let received = 0
    const limit = new Transform({ transform(chunk, _encoding, callback) {
      received += chunk.length
      callback(received > bytes ? new Error("Backup chunk exceeds its declared size.") : null, chunk)
    } })
    await pipeline(req, limit, createWriteStream(artifactPath(job), { flags: "r+", start: offset, flush: true }))
    if (received !== bytes) throw new Error("Incomplete backup upload chunk.")
    const completed = offset + bytes
    const done = completed === job.size
    await update(job, { completed, stage: done ? "validating" : "uploading" })
    if (done) void stage(job).catch(error => fail(job, error)).catch(reportError)
    json(res, 200, { job: snapshot(job) })
  } catch (error) {
    await truncate(artifactPath(job), offset)
    await update(job, { completed: offset, stage: "uploading" })
    if (!res.destroyed) json(res, 503, { error: error.code === "ENOSPC" ? "The backup server ran out of disk space." : "Upload interrupted. Retry this chunk." })
  } finally {
    uploading.delete(job.id)
  }
}

async function download(req, res, job) {
  if (job.stage !== "ready") return json(res, 409, { error: "The backup archive is still being prepared." })
  const range = typeof req.headers.range === "string" ? /^bytes=(\d+)-(\d*)$/.exec(req.headers.range) : null
  const start = range ? Number(range[1]) : 0
  const end = range?.[2] ? Math.min(Number(range[2]), job.size - 1) : job.size - 1

  if ((req.headers.range && !range) || !Number.isSafeInteger(start) || start > end) {
    res.writeHead(416, { ...privateHeaders, "Content-Range": `bytes */${job.size}` })
    return res.end()
  }

  const name = `music-site-${job.createdAt.replace(/[:.]/g, "-")}.musicbackup`
  const headers = { ...privateHeaders, "Content-Type": "application/octet-stream", "Content-Length": end - start + 1, "Content-Disposition": `attachment; filename="${name}"`, "Accept-Ranges": "bytes" }
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${job.size}`
  const stream = createReadStream(artifactPath(job), { start, end })
  res.writeHead(range ? 206 : 200, headers)
  await pipeline(stream, res).catch(() => undefined)
}

async function handle(req, res) {
  if (!matches(req.headers.authorization, digest(`Bearer ${secret}`).toString("hex"))) return json(res, 401, { error: "Backup service authorization required." })
  if (req.url === "/maintenance" && req.method === "GET") return json(res, 200, { active: Boolean(maintenance) })
  const owner = req.headers["x-backup-owner"]
  if (req.url === "/jobs" && req.method === "POST" && owner) return createJob(req, res, owner)

  if (req.url === "/rollback" && req.method === "POST" && owner === recoveryOwner) {
    if (maintenance || creatingJob || Array.from(jobs.values()).some(job => !terminal.has(job.stage))) return json(res, 409, { error: "A backup or restore is already in progress." })
    creatingJob = true

    try {
      const prior = await readJson(rollbackPath, null)
      if (!prior) return json(res, 404, { error: "There is no previous volume set available." })
      const running = await stack.running()
      const previous = await readJson(stack.overridePath)
      const record = { kind: "rollback", previous, running }
      await journal(record)

      try {
        await stack.stop(running)
        await writeJson(stack.overridePath, prior.override)
        await stack.start(running)
        await stack.health()
        await writeJson(rollbackPath, { override: previous, capturedAt: new Date().toISOString() })
        await endMaintenance()
        return json(res, 200, { ok: true })
      } catch (error) {
        await rollback(record)
        throw error
      }
    } finally {
      creatingJob = false
    }
  }

  const match = /^\/jobs\/([\da-f-]{36})(?:\/(upload|activate|download))?$/.exec(req.url ?? "")
  const job = match && jobs.get(match[1])
  if (!job) return json(res, 404, { error: "Backup job expired or was not found." })
  const action = match[2]
  if (!action && req.method === "GET" && (owner === job.owner || (Date.now() - job.updatedAt <= retention && matches(req.headers["x-backup-status-token"], job.tokenHash)))) return json(res, 200, { job: snapshot(job) })
  if (owner !== job.owner) return json(res, 403, { error: "This backup belongs to a different admin." })
  if (action === "upload" && req.method === "PUT") return upload(req, res, job)
  if (action === "download" && req.method === "GET") return download(req, res, job)

  if (!action && req.method === "DELETE" && resumable.has(job.stage) && !uploading.has(job.id)) {
    await update(job, { stage: "failed", error: "Restore canceled." })
    await stack.removeVolumes(job.staged ?? [])
    await clearJobFiles(job)
    return json(res, 200, { job: snapshot(job) })
  }

  if (action === "activate" && req.method === "POST" && job.stage === "review" && !maintenance && req.headers["x-backup-confirm"] === "replace") {
    await jobPhase(job, "activating")
    json(res, 202, { job: snapshot(job) })
    void activate(job).catch(error => fail(job, error)).catch(reportError)
    return
  }

  return json(res, 409, { error: "This action is unavailable for the current backup stage." })
}

function reportError(error) {
  console.error("Site backup worker error", error.code ?? error.message)
}

setInterval(() => prune().catch(reportError), 30 * 60 * 1000).unref()
const server = createServer((req, res) => {
  handle(req, res).catch(error => {
    reportError(error)

    if (!res.headersSent && !res.destroyed) json(res, 503, { error: error.code ? "The backup service could not access its files." : error.message })
    else res.destroy()
  })
})
server.listen(config.port ?? 8789, config.bind ?? "127.0.0.1")
