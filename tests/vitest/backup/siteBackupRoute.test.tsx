import { NextResponse } from "next/server"
import { afterEach, expect, test, vi } from "vitest"
import { GET, POST } from "@/app/api/backup/site/[[...parts]]/route"

const requireOwner = vi.hoisted(() => vi.fn())

vi.mock("@/libs/commerceHttp", () => ({
  requireCommerceUser: requireOwner,
  privateNoStore: { "Cache-Control": "private, no-store" },
}))

afterEach(() => {
  requireOwner.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const workerUrl = "http://backup.internal.example:8789"
const workerToken = "fixture-worker-token"

function configure(url: string, token: string) {
  requireOwner.mockResolvedValue({ id: "fixture-owner" })
  vi.stubEnv("SITE_BACKUP_WORKER_URL", url)
  vi.stubEnv("SITE_BACKUP_WORKER_TOKEN", token)
}

function start() {
  return POST(new Request("https://music.example.test/api/backup/site", {
    method: "POST",
    headers: { Host: "music.example.test", Origin: "https://music.example.test" },
    body: JSON.stringify({ kind: "export" }),
  }), { params: Promise.resolve({}) })
}

const testMissingSettings = test.each([
  ["", workerToken, ["SITE_BACKUP_WORKER_URL"]],
  [workerUrl, "", ["SITE_BACKUP_WORKER_TOKEN"]],
  [" ", "", ["SITE_BACKUP_WORKER_URL", "SITE_BACKUP_WORKER_TOKEN"]],
] as const)

testMissingSettings("identifies each missing setting and how to fix it", async (url, token, missing) => {
  configure(url, token)
  const fetchWorker = vi.fn()
  vi.stubGlobal("fetch", fetchWorker)
  const response = await start()
  expect(response.status).toBe(503)
  const { error } = await response.json()
  expect(error.match(/SITE_BACKUP_WORKER_(URL|TOKEN)/g)).toEqual(missing)
  expect(error).toContain("Redeploy the website")
  expect(fetchWorker).not.toHaveBeenCalled()
})

test("explains an unreachable worker and rejected token without disclosing their values", async () => {
  configure(workerUrl, workerToken)
  const fetchWorker = vi.fn()
    .mockRejectedValueOnce(new Error(workerUrl))
    .mockResolvedValueOnce(new Response(workerToken, { status: 401 }))
  vi.stubGlobal("fetch", fetchWorker)

  const connection = await start()
  const connectionError = (await connection.json()).error
  expect(connection.status).toBe(503)
  expect(connectionError).toContain("Check that the service is running")
  expect(connectionError).not.toContain(workerUrl)

  const authorization = await start()
  const authorizationError = (await authorization.json()).error
  expect(authorization.status).toBe(503)
  expect(authorizationError).toContain("Set SITE_BACKUP_WORKER_TOKEN")
  expect(authorizationError).not.toContain(workerToken)
})

test("forwards configured owner requests to the private worker", async () => {
  configure(workerUrl, workerToken)
  const fetchWorker = vi.fn(async (_url: URL, init: RequestInit) => {
    const headers = new Headers(init.headers)
    expect(headers.get("authorization")).toBe(`Bearer ${workerToken}`)
    expect(headers.get("x-backup-owner")).toBe("fixture-owner")
    return NextResponse.json({ job: { stage: "preparing" } }, { status: 201 })
  })
  vi.stubGlobal("fetch", fetchWorker)
  const response = await start()
  expect(response.status).toBe(201)
  expect(await response.json()).toEqual({ job: { stage: "preparing" } })
  expect(fetchWorker.mock.calls[0][0].href).toBe(`${workerUrl}/jobs`)
})

test("keeps configuration details from non-owners and status-token-only requests", async () => {
  configure("", "")
  requireOwner.mockResolvedValue(NextResponse.json({ error: "Only the site owner can do this." }, { status: 403 }))
  expect((await start()).status).toBe(403)

  const id = "12345678-1111-2222-3333-123456789012"
  const response = await GET(new Request(`https://music.example.test/api/backup/site/${id}`, {
    headers: { "X-Backup-Status-Token": "a".repeat(43) },
  }), { params: Promise.resolve({ parts: [id] }) })
  expect(response.status).toBe(503)
  expect(await response.text()).not.toContain("SITE_BACKUP_WORKER")
})
