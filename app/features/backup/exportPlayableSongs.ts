import { readJsonBody } from "@/libs/errorText"
import { downloadBlob, openArchiveFile } from "./downloadBlob"
import { tarEntryHeaders, tarEntryPadding } from "./tarClient"

type ExportPage = {
  files: { id: number; names: string[] }[]
  nextAfter: number | null
}

type SongExportResult = { downloaded: number; skipped: number }
export type SongExportProgress = SongExportResult & { total: number | null }

async function requestWithTimeout<T>(cancellation: AbortSignal, request: (signal: AbortSignal) => Promise<T>) {
  cancellation.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort(cancellation.reason)
  cancellation.addEventListener("abort", cancel, { once: true })
  const timeout = setTimeout(() => controller.abort(new DOMException("The request expired.", "TimeoutError")), 120_000)

  try {
    return await request(controller.signal)
  } catch (error) {
    controller.signal.throwIfAborted()
    throw error
  } finally {
    clearTimeout(timeout)
    cancellation.removeEventListener("abort", cancel)
  }
}

async function downloadSong(url: string, cancellation: AbortSignal) {
  try {
    return await requestWithTimeout(cancellation, async signal => {
      const response = await fetch(url, { cache: "no-store", signal })
      return response.ok ? await response.blob() : null
    })
  } catch {
    cancellation.throwIfAborted()
    return null
  }
}

async function songUrls(ids: number[], cancellation: AbortSignal) {
  const { files } = await requestWithTimeout(cancellation, async signal => {
    const response = await fetch("/api/backup/songs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
      signal,
    })
    return readJsonBody<{ files: { id: number; url: string }[] }>(response, "Get song files")
  })
  return new Map(files.map(file => [file.id, file.url]))
}

async function* songArchive(progress: (current: SongExportProgress) => void, cancellation: AbortSignal) {
  let after: number | null = 0
  let downloaded = 0
  let skipped = 0
  const pages: ExportPage["files"][] = []
  let total = 0
  progress({ downloaded, skipped, total: null })

  while (after !== null) {
    const page: ExportPage = await requestWithTimeout(cancellation, async signal => {
      const response = await fetch(`/api/backup/songs?after=${after}&inventory=1`, { signal })
      return readJsonBody<ExportPage>(response, "Prepare song export")
    })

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
    const urls = await songUrls(page.map(song => song.id), cancellation)

    for (const { id, names } of page) {
      // Keep one song in memory so the TAR header can use its actual size.
      const url = urls.get(id)
      let blob = url ? await downloadSong(url, cancellation) : null

      if (url && !blob?.size) {
        const refreshed = await songUrls([id], cancellation).catch(() => null)
        cancellation.throwIfAborted()
        const freshUrl = refreshed?.get(id)
        if (freshUrl) blob = await downloadSong(freshUrl, cancellation)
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

export async function exportPlayableSongs(onProgress: (progress: SongExportProgress) => void, cancellation = new AbortController().signal) {
  const fileName = `playable-songs-${new Date().toISOString().slice(0, 10)}.tar.gz`
  const compression = new CompressionStream("gzip")
  let target: Awaited<ReturnType<typeof openArchiveFile>>

  try {
    target = await openArchiveFile(fileName, "Compressed song archive", ".tar.gz", "application/gzip")
  } catch (error) {
    // the browser's own words go back with it, so the screen can show why no archive was made
    if (error instanceof DOMException && error.name === "AbortError") return { pickerError: `${error.name}: ${error.message}` }
    throw error
  }

  try {
    cancellation.throwIfAborted()
    const chunks = songArchive(onProgress, cancellation)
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
    }).pipeThrough(compression, { signal: cancellation })

    if (target) {
      await stream.pipeTo(target, { signal: cancellation })
    } else {
      const archive = await new Response(stream).blob()
      cancellation.throwIfAborted()
      downloadBlob(archive, fileName)
    }

    return { ...result, savedToFile: Boolean(target) }
  } catch (error) {
    await target?.abort(error).catch(() => undefined)

    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new Error("A request for the song archive timed out after two minutes.", { cause: error })
    }

    throw error
  }
}
