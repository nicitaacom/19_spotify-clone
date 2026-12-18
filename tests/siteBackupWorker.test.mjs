import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { promisify } from "node:util"

const exec = promisify(execFile)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const listen = server => new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server.address().port)))
const close = server => new Promise(resolve => server.close(resolve))
const executable = new URL("../ops/site-backup/worker.mjs", import.meta.url)

test("full backup replaces an isolated database and media and rolls back an unhealthy cutover", { timeout: 240_000 }, async t => {
  const project = `jokik_backup_test_${randomBytes(5).toString("hex")}`
  const directory = await mkdtemp(join(tmpdir(), "jokik-site-backup-test-"))
  const base = join(directory, "compose.json")
  const spool = join(directory, "spool")
  const config = join(directory, "config.json")
  const override = join(spool, "active-compose.json")
  const projectArgs = ["compose", "-p", project, "--project-directory", directory, "-f", base]
  const docker = async (...args) => (await exec("docker", args, { timeout: 60_000 })).stdout.trim()
  const original = (...args) => docker(...projectArgs, ...args)
  const compose = (...args) => docker(...projectArgs, "-f", override, ...args)
  const secret = randomBytes(32).toString("base64url")
  const password = randomBytes(16).toString("hex")
  let worker
  let workerOutput = ""
  let failHealth = false
  let gateway

  t.after(async () => {
    if (worker && worker.exitCode === null && worker.signalCode === null) {
      await new Promise(resolve => {
        worker.once("exit", resolve)
        worker.kill()
      })
    }

    if (gateway) await close(gateway)
    await compose("down", "--volumes", "--remove-orphans").catch(() => undefined)
    await original("down", "--volumes", "--remove-orphans").catch(() => undefined)
    const volumes = (await docker("volume", "ls", "--format", "{{.Name}}")).split("\n")

    for (const volume of volumes) {
      if (volume.startsWith(`${project}-backup-`)) await docker("volume", "rm", volume)
    }

    await rm(directory, { recursive: true, force: true })
  })

  await writeFile(base, JSON.stringify({
    services: {
      db: {
        image: "postgres:15-alpine", environment: { POSTGRES_PASSWORD: password },
        volumes: ["database:/var/lib/postgresql/data"],
        healthcheck: { test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "postgres"], interval: "1s", timeout: "1s", retries: 20 },
      },
      media: { image: "postgres:15-alpine", entrypoint: ["sh", "-c", "trap 'exit 0' TERM INT; while true; do sleep 1 & wait $!; done"], volumes: ["assets:/data"] },
    },
    volumes: { database: {}, assets: {} },
  }))
  await original("up", "-d", "--wait", "--wait-timeout", "30")
  const query = sql => compose("exec", "-T", "db", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql)
  const media = (...args) => compose("exec", "-T", "media", ...args)
  gateway = createServer((request, response) => {
    if (failHealth) response.writeHead(503).end()
    else if (request.url === "/auth/v1/health") response.end("{}")
    else if (request.url.startsWith("/rest/v1/19_songs?") || request.url === "/storage/v1/bucket") response.end("[]")
    else if (request.url?.startsWith("/storage/v1/object/authenticated/")) {
      const file = request.url.split("/").at(-1)
      void media("cat", `/data/${file}`).then(data => response.end(data), () => response.writeHead(404).end())
    } else response.writeHead(404).end()
  })
  const gatewayPort = await listen(gateway)
  const placeholder = createServer()
  const workerPort = await listen(placeholder)
  await close(placeholder)
  await writeFile(config, JSON.stringify({
    project, composeFile: base, spool, destination: "Isolated test site", healthUrl: `http://127.0.0.1:${gatewayPort}`, port: workerPort,
    maxArchiveBytes: 128 * 1024 * 1024, database: { key: "postgres" }, volumes: [
      {
        key: "postgres",
        service: "db",
        target: "/var/lib/postgresql/data"
      }, {
        key: "media",
        service: "media",
        target: "/data"
      },
    ],
  }))

  const env = {
    ...process.env, SITE_BACKUP_CONFIG: config, SITE_BACKUP_WORKER_TOKEN: secret,
    SITE_BACKUP_KEY: randomBytes(32).toString("base64"), SUPABASE_SERVICE_ROLE_KEY: "isolated-fixture-key",
  }

  const startWorker = () => {
    worker = spawn(process.execPath, [executable.pathname], { env, stdio: ["ignore", "pipe", "pipe"] })
    worker.stderr.on("data", chunk => { workerOutput += chunk.toString() })
  }

  startWorker()

  async function request(path, options = {}) {
    return fetch(`http://127.0.0.1:${workerPort}${path}`, {
      ...options, headers: { Authorization: `Bearer ${secret}`, "X-Backup-Owner": "admin", ...options.headers }, signal: AbortSignal.timeout(35_000),
    })
  }

  async function waitFor(path, stages) {
    let last

    for (let i = 0; i < 240; i++) {
      const { job } = await (await request(path)).json()
      assert.ok(job, workerOutput)
      if (stages.includes(job.stage) || job.stage === "failed") return job
      last = job
      await sleep(250)
    }

    throw new Error(`Timed out waiting for ${stages.join(", ")} in ${last?.stage}. ${workerOutput}`)
  }

  async function waitForWorker() {
    for (let i = 0; i < 50; i++) {
      const response = await request("/maintenance").catch(() => null)
      if (response?.ok) return
      await sleep(100)
    }

    throw new Error(`The backup worker did not start. ${workerOutput}`)
  }

  await waitForWorker()

  await query(`CREATE SCHEMA auth; CREATE TABLE auth.users (id int PRIMARY KEY, email text);
    CREATE SCHEMA storage; CREATE TABLE storage.objects (bucket_id text, name text);
    CREATE TABLE "19_songs" (id int PRIMARY KEY, title text, author text, tags text[], song_path text);
    CREATE TABLE "19_playlists" (id int PRIMARY KEY, title text, song_order int[]);
    CREATE TABLE "19_liked_songs" (user_id int, song_id int);
    CREATE TABLE "19_playlist_orders" (user_id int, playlist_id int, status text);
    INSERT INTO auth.users VALUES (1,'restore@example.invalid');
    INSERT INTO "19_songs" VALUES (1,'Original title','Artist',ARRAY['tag','électro'],'fixture.mp3');
    INSERT INTO "19_playlists" VALUES (1,'Mix',ARRAY[1]);
    INSERT INTO "19_liked_songs" VALUES (1,1);
    INSERT INTO "19_playlist_orders" VALUES (1,1,'paid');
    INSERT INTO storage.objects VALUES ('songs','fixture.mp3'),('images','cover.png');`)
  await media("sh", "-c", "printf 'original audio' > /data/fixture.mp3 && printf 'original cover' > /data/cover.png")

  const created = await request("/jobs", { method: "POST", body: '{"kind":"export"}' })
  assert.equal(created.status, 201)
  const { job: exported, statusToken } = await created.json()
  const exportPath = `/jobs/${exported.id}`
  const statusOnly = await request(exportPath, { headers: { "X-Backup-Owner": "guest", "X-Backup-Status-Token": statusToken } })
  assert.equal(statusOnly.status, 200)
  assert.equal((await request(`${exportPath}/download`, { headers: { "X-Backup-Owner": "guest", "X-Backup-Status-Token": statusToken } })).status, 403)
  const ready = await waitFor(exportPath, ["ready"])
  assert.equal(ready.stage, "ready", ready.error)
  assert.equal((await (await request("/maintenance")).json()).active, false)
  const archiveResponse = await request(`${exportPath}/download`)
  assert.equal(archiveResponse.status, 200)
  const archive = Buffer.from(await archiveResponse.arrayBuffer())
  assert.equal(archive.length, ready.size)
  assert.equal(archive.includes(Buffer.from("original audio")), false)
  const range = await request(`${exportPath}/download`, { headers: { Range: "bytes=0-8" } })
  assert.equal(range.status, 206)
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), archive.subarray(0, 9))

  await query(`UPDATE "19_songs" SET title = 'Changed after backup'; INSERT INTO auth.users VALUES (2,'new@example.invalid');`)
  await media("sh", "-c", "printf 'changed audio' > /data/fixture.mp3 && printf 'new file' > /data/new.mp3")

  async function stage(bytes, restartDuringUpload = false) {
    const response = await request("/jobs", { method: "POST", body: JSON.stringify({ kind: "import", size: bytes.length }) })
    assert.equal(response.status, 201)
    const { job } = await response.json()
    const path = `/jobs/${job.id}`

    const chunk = (start, end, offset = start) => request(`${path}/upload`, {
      method: "PUT", headers: { "X-Backup-Offset": String(offset), "X-Backup-Length": String(end - start) }, body: bytes.subarray(start, end),
    })

    assert.equal((await chunk(0, 10, 1)).status, 409)
    const first = await chunk(0, 10)
    assert.equal((await first.json()).job.completed, 10)

    if (restartDuringUpload) {
      await new Promise(resolve => {
        worker.once("exit", resolve)
        worker.kill("SIGKILL")
      })
      startWorker()
      await waitForWorker()
      assert.equal((await (await request(path)).json()).job.completed, 10)
    }

    const rest = await chunk(10, bytes.length)
    assert.equal(rest.status, 200)
    return { path, result: await waitFor(path, ["review"]) }
  }

  const corrupted = Buffer.from(archive)
  corrupted[100] ^= 1
  const invalid = await stage(corrupted)
  assert.equal(invalid.result.stage, "failed")
  assert.match(invalid.result.error, /damaged|different recovery key/)
  assert.equal(await query('SELECT title FROM "19_songs"'), "Changed after backup")

  const pending = await stage(archive)
  assert.equal(pending.result.stage, "review", pending.result.error)
  assert.equal(pending.result.destination, "Isolated test site")
  assert.equal((await request(`${pending.path}/activate`, { method: "POST" })).status, 409)
  failHealth = true
  const replace = path => request(`${path}/activate`, { method: "POST", headers: { "X-Backup-Confirm": "replace" } })
  assert.equal((await replace(pending.path)).status, 202)
  const failed = await waitFor(pending.path, ["restored"])
  assert.equal(failed.stage, "failed")
  assert.match(failed.error, /rolled back/)
  assert.equal(await query('SELECT title FROM "19_songs"'), "Changed after backup")
  assert.equal(await media("cat", "/data/fixture.mp3"), "changed audio")

  failHealth = false
  const accepted = await stage(archive, true)
  assert.equal(accepted.result.stage, "review", accepted.result.error)
  assert.equal((await replace(accepted.path)).status, 202)
  const restored = await waitFor(accepted.path, ["restored"])
  assert.equal(restored.stage, "restored", restored.error)
  assert.equal(await query('SELECT title, author, tags FROM "19_songs"'), 'Original title|Artist|{tag,électro}')
  assert.equal(await query('SELECT count(*) FROM auth.users; SELECT song_id FROM "19_liked_songs"; SELECT song_order FROM "19_playlists"; SELECT status FROM "19_playlist_orders";'), "1\n1\n{1}\npaid")
  assert.equal(await media("cat", "/data/fixture.mp3"), "original audio")
  assert.equal(await media("cat", "/data/cover.png"), "original cover")
  await assert.rejects(media("test", "-e", "/data/new.mp3"))

  const rollback = await request("/rollback", { method: "POST", headers: { "X-Backup-Owner": "host-operator" } })
  assert.equal(rollback.status, 200)
  assert.equal(await query('SELECT title FROM "19_songs"'), "Changed after backup")
  assert.equal(await media("cat", "/data/new.mp3"), "new file")
})
