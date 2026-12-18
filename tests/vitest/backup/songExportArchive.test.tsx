// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest"
import { gunzipSync } from "node:zlib"
import { exportPlayableSongs } from "@/app/features/backup/exportPlayableSongs"
import { parseTar } from "@/app/features/backup/tarClient"

const downloadBlob = vi.hoisted(() => vi.fn<(blob: Blob, name: string) => void>())
vi.mock("@/app/features/backup/downloadBlob", async importOriginal => ({ ...await importOriginal<typeof import("@/app/features/backup/downloadBlob")>(), downloadBlob }))

afterEach(() => {
  downloadBlob.mockClear()
  vi.unstubAllGlobals()
})

test("one archive contains audio from multiple entitlement pages and skips unavailable files", async () => {
  vi.stubGlobal("window", {})
  const requests = vi.fn(async (path: string) => {
    switch (path) {
      case "/api/backup/songs?after=0&inventory=1":
        return new Response(JSON.stringify({ nextAfter: 2, files: [
          {
            id: 1,
            names: ["Songs/free/02-free.mp3", "Songs/mix/01-free.mp3"]
          }, {
            id: 2,
            names: ["Songs/free/01-unavailable.mp3"]
          },
        ] }))
      case "/api/backup/songs?after=2&inventory=1":
        return new Response(JSON.stringify({ nextAfter: 3, files: [] }))
      case "/api/backup/songs?after=3&inventory=1":
        return new Response(JSON.stringify({ nextAfter: null, files: [{ id: 4, names: ["Songs/Other Songs/4-purchased.m4a"] }, { id: 5, names: ["Songs/Other Songs/5-missing.mp3"] }] }))
      case "/api/backup/songs":
        return new Response(JSON.stringify({ files: [{ id: 1, url: "https://storage.example.test/first" }, { id: 2, url: "https://storage.example.test/unavailable" }, { id: 4, url: "https://storage.example.test/second" }] }))
      case "https://storage.example.test/first": return new Response("First audio")
      case "https://storage.example.test/unavailable": throw new TypeError("The storage request disconnected")
      case "https://storage.example.test/second": return new Response("Second audio")
      default: throw new Error(`Unexpected request for ${path}`)
    }
  })
  vi.stubGlobal("fetch", requests)
  const onProgress = vi.fn()
  expect(await exportPlayableSongs(onProgress)).toEqual({ downloaded: 2, skipped: 2, savedToFile: false })
  expect(downloadBlob).toHaveBeenCalledOnce()
  const [blob, fileName] = downloadBlob.mock.calls[0]
  expect(fileName).toMatch(/^playable-songs-.*\.tar\.gz$/)
  const entries = parseTar(gunzipSync(Buffer.from(await blob.arrayBuffer())))

  expect(Array.from(entries, ([name, bytes]) => [name, bytes.toString()])).toEqual([
    ["Songs/free/02-free.mp3", "First audio"], ["Songs/mix/01-free.mp3", "First audio"], ["Songs/Other Songs/4-purchased.m4a", "Second audio"],
  ])

  expect(onProgress).toHaveBeenLastCalledWith({ downloaded: 2, skipped: 2, total: 4 })
  expect(requests.mock.calls.filter(([url]) => url.endsWith("/first"))).toHaveLength(1)
})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(finish => { resolve = finish })
  return { promise, resolve }
}

test("the native file picker streams the archive to a single file", async () => {
  const chunks: Uint8Array[] = []
  const closeFile = deferred()
  const closing = deferred()
  const picker = mockFilePicker({
    write: chunk => { chunks.push(chunk) },
    close: () => {
      closing.resolve()
      return closeFile.promise
    },
  })
  mockOneSong()
  const finished = vi.fn()
  const transfer = exportPlayableSongs(vi.fn()).then(finished)
  await closing.promise
  expect(finished).not.toHaveBeenCalled()
  closeFile.resolve()
  await transfer
  expect(finished).toHaveBeenCalledWith({ downloaded: 1, skipped: 0, savedToFile: true })
  expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: expect.stringMatching(/^playable-songs-.*\.tar\.gz$/) }))
  expect(downloadBlob).not.toHaveBeenCalled()
  expect(parseTar(gunzipSync(Buffer.concat(chunks))).get("Songs/folder/audio.mp3")?.toString()).toBe("Audio")
})

function mockFilePicker(sink: UnderlyingSink<Uint8Array>) {
  const picker = vi.fn(async () => ({ createWritable: async () => new WritableStream(sink) }))
  const browser = { showSaveFilePicker: picker, get top() { return this } }
  vi.stubGlobal("window", browser)
  return picker
}

function mockOneSong() {
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    if (path.includes("inventory=1")) return new Response(JSON.stringify({ nextAfter: null, files: [{ id: 1, names: ["Songs/folder/audio.mp3"] }] }))
    if (path === "/api/backup/songs") return new Response(JSON.stringify({ files: [{ id: 1, url: "/audio" }] }))
    return new Response("Audio")
  }))
}

test("canceling a pending request aborts the selected file", async () => {
  const requested = deferred()
  const abort = vi.fn()
  const close = vi.fn()
  mockFilePicker({ abort, close })

  vi.stubGlobal("fetch", vi.fn((_path: string, options: RequestInit) => new Promise((_resolve, reject) => {
    const signal = options.signal!
    signal.addEventListener("abort", () => reject(signal.reason), { once: true })
    requested.resolve()
  })))

  const controller = new AbortController()
  const transfer = exportPlayableSongs(vi.fn(), controller.signal)
  const completion = expect(transfer).rejects.toMatchObject({ name: "AbortError" })
  await requested.promise
  controller.abort()
  await completion
  expect(abort).toHaveBeenCalledOnce()
  expect(close).not.toHaveBeenCalled()
  expect(downloadBlob).not.toHaveBeenCalled()
})

test("a failed file write reports the error and a new export can succeed", async () => {
  const close = vi.fn()
  mockFilePicker({ close, write: () => { throw new Error("No space left") } })
  mockOneSong()
  await expect(exportPlayableSongs(vi.fn())).rejects.toThrow("No space left")
  expect(close).not.toHaveBeenCalled()
  expect(downloadBlob).not.toHaveBeenCalled()
  mockFilePicker({ close })
  await expect(exportPlayableSongs(vi.fn())).resolves.toMatchObject({ savedToFile: true })
  expect(close).toHaveBeenCalledOnce()
})

test("a timed out song list request aborts the selected file and explains the failure", async () => {
  const abort = vi.fn()
  mockFilePicker({ abort })
  vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("Request expired", "TimeoutError") }))
  await expect(exportPlayableSongs(vi.fn())).rejects.toThrow("timed out after two minutes")
  expect(abort).toHaveBeenCalledOnce()
})
