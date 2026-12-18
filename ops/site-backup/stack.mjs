import { execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import { lstat, open, readFile, readdir, realpath, rename, rm, statfs } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { createGzip } from "node:zlib"

const exec = promisify(execFile)
const privateFiles = ["--exclude=.env.local", "--exclude=.env.local.*"]
const privatePath = /(?:^|\/)\.env\.local(?:[./]|$)/
const keyPattern = /^[a-z][a-z0-9_-]{0,62}$/
const inspectFormat = '{{json .Image}}\n{{json .Mounts}}'

export async function writeJson(path, data) {
  const file = await open(`${path}.tmp`, "w", 0o600)

  try {
    await file.writeFile(JSON.stringify(data))
    await file.sync()
  } finally {
    await file.close()
  }

  await rename(`${path}.tmp`, path)
  const dir = await open(dirname(path), "r")
  try { await dir.sync() } finally { await dir.close() }
}

export async function readJson(path, fallback) {
  if (privatePath.test(path)) throw new Error("Use a dedicated backup configuration file.")

  try {
    const resolved = await realpath(path)
    if (privatePath.test(resolved)) throw new Error("Use a dedicated backup configuration file.")
    return JSON.parse(await readFile(resolved, "utf8"))
  } catch (error) {
    if (error.code === "ENOENT" && fallback !== undefined) return fallback
    throw error
  }
}

async function command(program, args, options) {
  try {
    const { stdout } = await exec(program, args, { timeout: 240_000, maxBuffer: 2 * 1024 * 1024, ...options })
    return stdout.trim()
  } catch (error) {
    // Docker and database errors can contain runtime connection strings. Keep them out of job status and logs.
    throw new Error(`${program} ${args[0]} failed${Number.isInteger(error.code) ? ` (exit ${error.code})` : ""}.`)
  }
}

const docker = (...args) => command("docker", args)

function streamed(program, args, callback) {
  const child = spawn(program, args, { stdio: ["pipe", "pipe", "ignore"] })
  const exited = new Promise((resolveExit, reject) => {
    child.once("error", reject)
    child.once("close", code => code === 0 ? resolveExit() : reject(new Error(`${program} ${args[0]} failed (exit ${code}).`)))
  })
  return Promise.all([exited, callback(child)]).catch(error => {
    child.kill("SIGKILL")
    throw error
  })
}

export async function availableBytes(path) {
  const { bavail, bsize } = await statfs(path)
  return bavail * bsize
}

export function loadStack(config, spool, healthKey) {
  const { project, composeFile, database, volumes, healthUrl } = config

  if (!keyPattern.test(project) || !isAbsolute(composeFile ?? "") || privatePath.test(composeFile) || !Array.isArray(volumes) || volumes.length < 2 || !healthKey) {
    throw new Error("Configure the dedicated Supabase Compose project, database and storage mounts, and health key.")
  }

  if (volumes.some(volume => !keyPattern.test(volume.key) || !keyPattern.test(volume.service) || !isAbsolute(volume.target ?? "") || privatePath.test(volume.target)) || new Set(volumes.map(volume => volume.key)).size !== volumes.length) {
    throw new Error("Configure unique keys and absolute container mount targets for all backup volumes.")
  }

  const databaseVolume = volumes.find(volume => volume.key === database?.key)
  if (!databaseVolume || (database.subdirectory && !/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/.test(database.subdirectory))) throw new Error("Configure the PostgreSQL data mount.")
  const healthBase = new URL(healthUrl)
  if (!['http:', 'https:'].includes(healthBase.protocol) || healthBase.username || healthBase.password) throw new Error("Configure a Supabase gateway URL for restore checks.")
  const overridePath = join(spool, "active-compose.json")

  const baseArgs = ["compose", "--project-name", project, "--project-directory", resolve(composeFile, ".."), "-f", composeFile]
  const compose = (...args) => docker(...baseArgs, "-f", overridePath, ...args)

  async function running() {
    return (await compose("ps", "--status", "running", "--services")).split("\n").filter(Boolean)
  }

  async function mounts() {
    const list = []

    for (const { key, service, target } of volumes) {
      const container = await compose("ps", "-q", service)
      if (!/^[a-f0-9]{12,64}$/.test(container)) throw new Error(`Start the configured ${service} service first.`)
      const [image, mounts] = (await docker("inspect", "--format", inspectFormat, container)).split("\n").map(line => JSON.parse(line))
      const mount = mounts.find(mount => mount.Destination === target)

      if (!mount?.Source || !isAbsolute(mount.Source) || !["bind", "volume"].includes(mount.Type)) {
        throw new Error(`Cannot locate the configured ${service} storage mount.`)
      }

      const source = await realpath(mount.Source)

      if (source === "/" || privatePath.test(source) || source === spool || source.startsWith(`${spool}/`) || spool.startsWith(`${source}/`)) {
        throw new Error("The backup data mounts must be separate from the backup work directory.")
      }

      if (list.some(entry => entry.source === source || source.startsWith(`${entry.source}/`) || entry.source.startsWith(`${source}/`))) {
        throw new Error("Backup data mounts must be distinct and cannot contain one another.")
      }

      list.push({ key, source, image, target, service, container })
    }

    const pg = list.find(entry => entry.key === database.key)
    const data = join(pg.source, database.subdirectory ?? "")

    if ((await lstat(join(data, "pg_wal"))).isSymbolicLink() || (await readdir(join(data, "pg_tblspc"))).length) {
      throw new Error("External PostgreSQL WAL and tablespaces require a different volume layout.")
    }

    return list
  }

  async function checkShutdown(mounts) {
    const pg = mounts.find(entry => entry.key === database.key)
    const output = await docker("run", "--rm", "--network", "none", "--read-only", "--mount", `type=bind,src=${pg.source},dst=/data,readonly`,
      "--entrypoint", "pg_controldata", pg.image, join("/data", database.subdirectory ?? ""))
    if (!/^Database cluster state:\s+shut down\s*$/m.test(output)) throw new Error("PostgreSQL did not shut down cleanly.")
  }

  async function health() {
    const container = await compose("ps", "-q", databaseVolume.service)
    const sql = `SELECT count(*) FROM auth.users; SELECT count(*) FROM public."19_songs";
      SELECT COALESCE(jsonb_agg(sample), '[]'::jsonb) FROM (
        SELECT DISTINCT ON (bucket_id) bucket_id, name FROM storage.objects
        WHERE bucket_id IN ('songs', 'images') ORDER BY bucket_id, name
      ) sample;`
    const result = await docker("exec", container, "sh", "-c", 'PGPASSWORD="$POSTGRES_PASSWORD" psql -v ON_ERROR_STOP=1 -At -U postgres -d postgres -c "$1"', "sh", sql)
    const objects = JSON.parse(result.split("\n").at(-1))
    const headers = { apikey: healthKey, Authorization: `Bearer ${healthKey}` }

    const check = async (path, range) => {
      const requestHeaders = range ? { ...headers, Range: "bytes=0-0" } : headers
      const response = await fetch(new URL(path, healthBase), { headers: requestHeaders, signal: AbortSignal.timeout(10_000), redirect: "error" })
      if (!response.ok) throw new Error("The Supabase gateway did not pass its auth or storage health check.")
      return response
    }

    await (await check("/auth/v1/health")).body?.cancel()
    await (await check("/rest/v1/19_songs?select=id&limit=1")).body?.cancel()
    await (await check("/storage/v1/bucket")).body?.cancel()

    for (const { bucket_id, name } of objects) {
      const path = name.split("/").map(encodeURIComponent).join("/")
      const response = await check(`/storage/v1/object/authenticated/${bucket_id}/${path}`, true)
      const reader = response.body?.getReader()
      if (!reader) throw new Error("The restored storage object did not return data.")
      const { value } = await reader.read()
      await reader.cancel()
      if (!value?.length) throw new Error("The restored storage object did not return data.")
    }
  }

  async function newVolumes(jobId) {
    const result = []

    try {
      for (const { key } of volumes) {
        const name = `${project}-backup-${jobId}-${key}`
        await docker("volume", "create", "--label", `jokik.backup.job=${jobId}`, name)
        result.push({ key, name, source: await docker("volume", "inspect", "--format", "{{.Mountpoint}}", name) })
      }

      return result
    } catch (error) {
      await removeVolumes(result)
      throw error
    }
  }

  async function removeVolumes(entries) {
    for (const entry of entries) await docker("volume", "rm", entry.name).catch(() => undefined)
  }

  function override(entries) {
    const services = {}
    const named = {}

    for (const { key, service, target } of volumes) {
      const entry = entries.find(entry => entry.key === key)
      named[`backup_${key}`] = { external: true, name: entry.name }
      services[service] ??= { volumes: [] }
      services[service].volumes.push({ type: "volume", source: `backup_${key}`, target, volume: { nocopy: true } })
    }

    return { services, volumes: named }
  }

  return {
    overridePath, mounts, running, checkShutdown, health, newVolumes, removeVolumes, override,
    stop: services => compose("stop", "-t", "90", ...services),
    start: services => compose("up", "-d", "--wait", "--wait-timeout", "180", ...services),
  }
}

export async function volumeSize(source) {
  return Number((await command("du", ["-s", "--apparent-size", "--block-size=1", ...privateFiles, "--", source])).split("\t")[0])
}

export async function packVolume(source, path, onBytes) {
  const hash = createHash("sha256")
  let size = 0
  const progress = new Transform({ transform(chunk, _encoding, callback) {
    onBytes(chunk.length)
    callback(null, chunk)
  } })
  const digest = new Transform({ transform(chunk, _encoding, callback) {
    hash.update(chunk)
    size += chunk.length
    callback(null, chunk)
  } })
  await streamed("tar", ["-c", "--numeric-owner", ...privateFiles, "-C", source, "-f", "-", "."], child => {
    child.stdin.end()
    return pipeline(child.stdout, progress, createGzip({ level: 1 }), digest, createWriteStream(path, { mode: 0o600, flags: "wx" }))
  })
  return { size, sha256: hash.digest("hex") }
}

export async function unpackVolume(path, source, start, part, onBytes) {
  const stream = () => createReadStream(path, { start, end: start + part.size - 1 })
  const hash = createHash("sha256")
  for await (const chunk of stream()) hash.update(chunk)
  if (hash.digest("hex") !== part.sha256) throw new Error(`The ${part.key} volume checksum does not match.`)

  const progress = new Transform({ transform(chunk, _encoding, callback) {
    onBytes(chunk.length)
    callback(null, chunk)
  } })
  await streamed("tar", ["-xzf", "-", "--numeric-owner", "--same-owner", "--same-permissions", ...privateFiles, "-C", source], child => {
    child.stdout.resume()
    return pipeline(stream(), progress, child.stdin)
  })
  const location = relative(source, await realpath(source))
  if (location) throw new Error("The destination volume path changed during restore.")
}

export async function clean(path) {
  await rm(path, { recursive: true, force: true })
}
