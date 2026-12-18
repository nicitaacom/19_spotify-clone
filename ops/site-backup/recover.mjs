import { createReadStream } from "node:fs"
import { realpath, stat } from "node:fs/promises"

const endpoint = process.env.SITE_BACKUP_WORKER_URL ?? "http://127.0.0.1:8789"
const secret = process.env.SITE_BACKUP_WORKER_TOKEN
if (!secret) throw new Error("Set SITE_BACKUP_WORKER_TOKEN before running recovery.")
const headers = { Authorization: `Bearer ${secret}`, "X-Backup-Owner": "host-operator" }

async function call(path, options = {}) {
  const response = await fetch(new URL(path, endpoint), { ...options, headers: { ...headers, ...options.headers }, redirect: "error" })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error ?? "The recovery request failed.")
  return result
}

async function wait(path) {
  for (;;) {
    const { job } = await call(path)
    const progress = job.total ? ` ${Math.min(100, Math.floor(100 * job.completed / job.total))}%` : ""
    process.stdout.write(`${job.stage}${progress}\n`)
    if (job.stage === "failed") throw new Error(job.error)
    if (job.stage === "review" || job.stage === "restored") return job
    await new Promise(resolve => setTimeout(resolve, 2000))
  }
}

const [action, file, confirmation] = process.argv.slice(2)
const privatePath = /(?:^|\/)\.env\.local(?:[./]|$)/

if (action === "rollback" && file === "--replace") {
  await call("/rollback", { method: "POST" })
  process.stdout.write("Previous database and media restored.\n")
} else if (action === "restore" && file?.endsWith(".musicbackup") && confirmation === "--replace" && !privatePath.test(file)) {
  const archive = await realpath(file)
  if (privatePath.test(archive)) throw new Error("Choose a full-site .musicbackup archive.")
  const size = (await stat(archive)).size
  const { job } = await call("/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "import", size }) })
  const path = `/jobs/${job.id}`

  try {
    for (let offset = 0; offset < size; offset += 8 * 1024 * 1024) {
      const length = Math.min(8 * 1024 * 1024, size - offset)
      await call(`${path}/upload`, {
        method: "PUT", headers: { "X-Backup-Offset": String(offset), "X-Backup-Length": String(length) },
        body: createReadStream(archive, { start: offset, end: offset + length - 1 }), duplex: "half",
      })
      process.stdout.write(`Uploaded ${offset + length} of ${size} bytes\n`)
    }

    await wait(path)
    await call(`${path}/activate`, { method: "POST", headers: { "X-Backup-Confirm": "replace" } })
    await wait(path)
  } catch (error) {
    await call(path, { method: "DELETE" }).catch(() => undefined)
    throw error
  }
} else {
  process.stderr.write("Usage: node recover.mjs restore SNAPSHOT.musicbackup --replace | rollback --replace\n")
  process.exitCode = 1
}
