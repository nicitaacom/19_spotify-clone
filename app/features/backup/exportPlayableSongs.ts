import { readJsonBody } from "@/libs/errorText"
import { downloadBlob } from "./downloadBlob"
import { tarEntryHeaders, tarEntryPadding } from "./tarClient"

type ExportPage = {
  files: { name: string; url: string }[]
  skipped: number
  nextAfter: number | null
}

type SaveFilePicker = (options: {
  suggestedName: string
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<{ createWritable: () => Promise<WritableStream<Uint8Array>> }>

export type SongExportProgress = { downloaded: number; skipped: number }

async function downloadSong(url: string) {
  try {
    const response = await fetch(url, { cache: "no-store" })
    return response.ok ? await response.blob() : null
  } catch {
    return null
  }
}

async function* songArchive(progress: (current: SongExportProgress) => void) {
  let after: number | null = 0
  let downloaded = 0
  let skipped = 0

  while (after !== null) {
    const response = await fetch(`/api/backup/songs?after=${after}`)
    const page = await readJsonBody<ExportPage>(response, "Prepare song export")
    if (page.nextAfter !== null && (!Number.isSafeInteger(page.nextAfter) || page.nextAfter <= after)) {
      throw new Error("The song export stopped because the next page was invalid.")
    }
    skipped += page.skipped
    after = page.nextAfter

    for (const { name, url } of page.files) {
      // Keep one song in memory so the TAR header can use its actual size.
      const blob = await downloadSong(url)
      if (blob?.size) {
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
        downloaded++
      } else {
        skipped++
      }
      progress({ downloaded, skipped })
    }
  }

  if (!downloaded) throw new Error(skipped ? "The available audio files could not be downloaded." : "There are no available songs to export.")
  yield new Uint8Array(1024)
  return { downloaded, skipped }
}

async function openArchiveFile(fileName: string) {
  const picker = (window as Window & { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker
  if (!picker || window.top !== window) return null
  try {
    const file = await picker.call(window, {
      suggestedName: fileName,
      types: [{ description: "Compressed song archive", accept: { "application/gzip": [".tar.gz"] } }],
    })
    return await file.createWritable()
  } catch (error) {
    if (error instanceof DOMException && (error.name === "SecurityError" || error.name === "NotAllowedError")) return null
    throw error
  }
}

export async function exportPlayableSongs(onProgress: (progress: SongExportProgress) => void) {
  const fileName = `playable-songs-${new Date().toISOString().slice(0, 10)}.tar.gz`
  const target = await openArchiveFile(fileName)

  const chunks = songArchive(onProgress)
  let result: SongExportProgress = { downloaded: 0, skipped: 0 }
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
