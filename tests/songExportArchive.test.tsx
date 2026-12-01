// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest"
import { gunzipSync } from "node:zlib"
import { exportPlayableSongs } from "@/app/features/backup/exportPlayableSongs"
import { parseTar } from "@/app/features/backup/tarClient"

const downloadBlob = vi.hoisted(() => vi.fn<(blob: Blob, name: string) => void>())
vi.mock("@/app/features/backup/downloadBlob", () => ({ downloadBlob }))

afterEach(() => {
  downloadBlob.mockClear()
  vi.unstubAllGlobals()
})

test("one archive contains audio from multiple entitlement pages and skips unavailable files", async () => {
  vi.stubGlobal("window", {})
  const requests = vi.fn(async (path: string) => {
    switch (path) {
      case "/api/backup/songs?after=0":
        return new Response(JSON.stringify({ nextAfter: 2, skipped: 1, files: [
          { name: "1-free.mp3", url: "https://storage.example.test/first" }, { name: "2-unavailable.mp3", url: "https://storage.example.test/unavailable" },
        ] }))
      case "/api/backup/songs?after=2":
        return new Response(JSON.stringify({ nextAfter: 3, skipped: 0, files: [] }))
      case "/api/backup/songs?after=3":
        return new Response(JSON.stringify({ nextAfter: null, skipped: 0, files: [{ name: "4-purchased.m4a", url: "https://storage.example.test/second" }] }))
      case "https://storage.example.test/first": return new Response("First audio")
      case "https://storage.example.test/unavailable": throw new TypeError("The storage request disconnected")
      case "https://storage.example.test/second": return new Response("Second audio")
      default: throw new Error(`Unexpected request for ${path}`)
    }
  })
  vi.stubGlobal("fetch", requests)
  const onProgress = vi.fn()
  expect(await exportPlayableSongs(onProgress)).toEqual({ downloaded: 2, skipped: 2 })
  expect(downloadBlob).toHaveBeenCalledOnce()
  const [blob, fileName] = downloadBlob.mock.calls[0]
  expect(fileName).toMatch(/^playable-songs-.*\.tar\.gz$/)
  const entries = parseTar(gunzipSync(Buffer.from(await blob.arrayBuffer())))
  expect(Array.from(entries, ([name, bytes]) => [name, bytes.toString()])).toEqual([
    ["1-free.mp3", "First audio"], ["4-purchased.m4a", "Second audio"],
  ])
  expect(onProgress).toHaveBeenLastCalledWith({ downloaded: 2, skipped: 2 })
})

test("the native file picker streams the archive to a single file", async () => {
  const chunks: Uint8Array[] = []
  const target = new WritableStream<Uint8Array>({ write: chunk => { chunks.push(chunk) } })
  const picker = vi.fn(async () => ({ createWritable: async () => target }))
  const browser = { showSaveFilePicker: picker, get top() { return this } }
  vi.stubGlobal("window", browser)
  vi.stubGlobal("fetch", vi.fn(async (path: string) => path.startsWith("/api/")
    ? new Response(JSON.stringify({ nextAfter: null, skipped: 0, files: [{ name: "audio.mp3", url: "/audio" }] }))
    : new Response("Audio")))
  expect(await exportPlayableSongs(vi.fn())).toEqual({ downloaded: 1, skipped: 0 })
  expect(picker).toHaveBeenCalledOnce()
  expect(downloadBlob).not.toHaveBeenCalled()
  expect(parseTar(gunzipSync(Buffer.concat(chunks))).get("audio.mp3")?.toString()).toBe("Audio")
})
