import { useRef, useState } from "react"

import { errorText, httpErrorMessage } from "@/libs/errorText"
import { readSongUploadConflict, sameSongErrorText, SongUploadConflictError } from "@/libs/songCreateGuard"
import { fetchBilingualSongTags } from "@/libs/fetchBilingualSongTags"
import { MAX_ENTERED_SONG_TAGS } from "@/libs/songTags"
import {
  byteSendPercent,
  formatTimeLeft,
  remainingSendMs,
  SEND_QUIET_MS,
  STORED_CHECK_MS,
  storePercent,
  storeWaitLimitMs,
} from "@/libs/uploadProgress"

export async function ensureFileIsReadable(file: File, kind: "song" | "image") {
  // Chromium reports size 0 after the file is deleted or renamed, and a one-byte read still succeeds.
  if (file.size < 1) {
    throw new Error(`File "${file.name}" is not on disk. It was moved or renamed. Pick the ${kind} again.`)
  }

  try {
    const end = file.size - 1
    await file.slice(end, end + 1).arrayBuffer()
  } catch {
    throw new Error(`File "${file.name}" is not on disk. It was moved or renamed. Pick the ${kind} again.`)
  }
}

export function useSongUploadTransfer() {
  const [isPreparingAudio, setIsPreparingAudio] = useState(false)
  const [compressSizes, setCompressSizes] = useState<{ fromBytes: number; toBytes: number } | null>(null)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadSpeed, setUploadSpeed] = useState("")
  const [uploadTimeLeft, setUploadTimeLeft] = useState("")
  const [isStoringSong, setIsStoringSong] = useState(false)
  const [translatingTags, setTranslatingTags] = useState(false)
  const [uploadTagPreview, setUploadTagPreview] = useState<{ tags: string[]; added: number; full: boolean } | null>(null)
  const preparedAudio = useRef<{ source: File; prepared: File } | null>(null)
  const translatedTags = useRef<{ key: string; tags: string[] } | null>(null)

  const uploadViaApi = (
    formData: FormData,
    songName: string,
    files: File[],
    storedQuery: URLSearchParams,
    accessToken: string,
  ): Promise<{ id: number }> => {
    setIsStoringSong(false)
    setUploadProgress(0)
    setUploadSpeed("")
    setUploadTimeLeft("")
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      let settled = false
      let sendDone = false
      let lastBytes = 0
      let lastTick = Date.now()
      let speedTick = Date.now()
      const sendStarted = Date.now()
      let sendFinishedAt = sendStarted
      let sendMs = 3000
      let stopReason = ""
      let watch = 0
      let lastStoredCheck = 0
      let isCheckingStored = false

      const finish = (done: () => void) => {
        if (settled) return
        settled = true
        window.clearInterval(watch)
        done()
      }
      // the stored song is what ends the wait, not the POST answer - that answer sometimes never arrived after the
      // song was stored, and "Send it again" then stored it a 2nd time
      const selectStoredSongId = async () => {
        try {
          const response = await fetch(`/api/songs/upload-status?${storedQuery}&since=${sendStarted}`, { cache: "no-store", headers: { Authorization: `Bearer ${accessToken}` } })
          const bodyText = await response.text()

          if (!response.ok) {
            console.warn("[upload] stored check", response.status, bodyText.slice(0, 300))
            return null
          }

          const body = JSON.parse(bodyText) as { id?: number | null }
          return typeof body.id === "number" ? body.id : null
        } catch (error) {
          console.warn("[upload] stored check", errorText(error))
          return null
        }
      }

      const markSent = () => {
        if (sendDone) return
        sendDone = true
        sendFinishedAt = Date.now()
        sendMs = Math.max(3000, sendFinishedAt - sendStarted)
        setIsStoringSong(true)
        setUploadProgress(90)
        setUploadSpeed("")
        setUploadTimeLeft(formatTimeLeft(sendMs))
      }

      const stop = (message: string) => {
        stopReason = message
        xhr.abort()
        finish(() => reject(new Error(message)))
      }

      watch = window.setInterval(() => {
        if (settled) return
        const now = Date.now()

        if (!sendDone) {
          if (now - lastTick >= SEND_QUIET_MS) {
            stop(`Upload of "${songName}" stopped. No new bytes for ${SEND_QUIET_MS / 1000} seconds. Check the connection and send it again.`)
          }

          return
        }

        const waited = now - sendFinishedAt
        const left = sendMs - waited
        setUploadTimeLeft(left >= 1000 ? formatTimeLeft(left) : "")
        setUploadProgress(storePercent(waited, sendMs))

        if (!isCheckingStored && now - lastStoredCheck >= STORED_CHECK_MS) {
          lastStoredCheck = now
          isCheckingStored = true
          void selectStoredSongId().then(id => {
            isCheckingStored = false
            if (id === null) return
            finish(() => resolve({ id }))
            xhr.abort()
          })
        }

        if (waited >= storeWaitLimitMs(sendFinishedAt - sendStarted)) {
          stop(`Upload of "${songName}" was sent. The server did not finish storing it. Send it again.`)
        }
      }, 500)

      xhr.upload.onprogress = event => {
        lastTick = Date.now()
        if (!event.lengthComputable || sendDone) return
        const sentBytes = event.loaded
        const totalBytes = event.total
        const now = Date.now()
        const elapsed = (now - speedTick) / 1000

        if (sentBytes > lastBytes && elapsed > 0.2) {
          const perSec = (sentBytes - lastBytes) / elapsed
          setUploadSpeed(`${(perSec / 1024 / 1024).toFixed(1)} MB/s`)
          const leftMs = remainingSendMs(sentBytes, totalBytes, perSec)
          setUploadTimeLeft(leftMs == null ? "" : formatTimeLeft(leftMs))
          lastBytes = sentBytes
          speedTick = now
        }

        setUploadProgress(byteSendPercent(sentBytes, totalBytes))
        if (totalBytes > 0 && sentBytes >= totalBytes) markSent()
      }
      xhr.upload.onload = () => markSent()

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            finish(() => resolve(JSON.parse(xhr.responseText) as { id: number }))
          } catch (error) {
            const body = xhr.responseText.replace(/\s+/g, " ").trim().slice(0, 300)
            finish(() => reject(new Error(`Upload of "${songName}" returned HTTP ${xhr.status} with a body that is not JSON. ${errorText(error)} Body: ${body || "empty"}.`)))
          }

          return
        }

        const conflict = xhr.status === 409 ? readSongUploadConflict(xhr.responseText) : null

        if (conflict) {
          finish(() => reject(new SongUploadConflictError(conflict)))
          return
        }

        const sameSongError = sameSongErrorText(xhr.responseText)

        finish(() => reject(new Error(sameSongError || httpErrorMessage({
          action: `Upload of "${songName}"`,
          status: xhr.status,
          statusText: xhr.statusText,
          url: xhr.responseURL,
          bodyText: xhr.responseText,
          contentType: xhr.getResponseHeader("content-type") ?? "",
        }))))
      }
      xhr.onerror = () => {
        void (async () => {
          try {
            await ensureFileIsReadable(files[0], "song")
            if (files[1]) await ensureFileIsReadable(files[1], "image")
            finish(() => reject(new Error(`Upload of "${songName}" stopped: no response from the server. Check the connection and send it again.`)))
          } catch (error) {
            finish(() => reject(error instanceof Error ? error : new Error(`File "${songName}" is not on disk. It was moved or renamed. Pick the song again.`)))
          }
        })()
      }
      xhr.onabort = () => {
        finish(() => reject(new Error(stopReason || `Upload of "${songName}" stopped before the song row existed.`)))
      }
      xhr.open("POST", "/api/songs")
      xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`)
      xhr.send(formData)
    })
  }

  const prepareUploadAudio = async (source: File, duration: number) => {
    const cached = preparedAudio.current
    if (cached?.source === source) return cached.prepared

    setIsPreparingAudio(true)

    try {
      const { prepareSongUpload } = await import("@/libs/songUpload")
      let shownPercent = 0
      const prepared = await prepareSongUpload(source, duration, percent => {
        const progress = Math.min(99, Math.max(0, Math.round(percent)))
        if (progress === shownPercent) return
        shownPercent = progress
        setUploadProgress(progress)
      }, (fromBytes, toBytes) => setCompressSizes({ fromBytes, toBytes }))
      preparedAudio.current = { source, prepared }
      return prepared
    } finally {
      setIsPreparingAudio(false)
      setCompressSizes(null)
      setUploadProgress(0)
    }
  }

  const prepareUploadTags = async (typedTags: string[], signal: AbortSignal): Promise<{ tags: string[] } | { error: unknown }> => {
    const key = JSON.stringify(typedTags)
    const cached = translatedTags.current
    const cachedTags = cached?.key === key ? cached.tags : undefined
    const full = typedTags.length >= MAX_ENTERED_SONG_TAGS
    const needsTranslation = !cachedTags && typedTags.length > 0 && !full
    setTranslatingTags(needsTranslation)

    try {
      const tags = needsTranslation ? await fetchBilingualSongTags(typedTags, signal) : cachedTags ?? typedTags

      if (!signal.aborted) {
        if (needsTranslation) translatedTags.current = { key, tags }
        const entered = new Set(typedTags)
        setUploadTagPreview({ tags, added: tags.filter(tag => !entered.has(tag)).length, full })
      }

      return { tags }
    } catch (error) {
      // Let conversion finish so a retry after a translation failure can reuse the prepared file.
      return { error }
    } finally {
      if (!signal.aborted) setTranslatingTags(false)
    }
  }

  const clearPreparedAudio = () => {
    preparedAudio.current = null
  }

  const clearPreparedSong = () => {
    clearPreparedAudio()
    translatedTags.current = null
  }

  const resetTransferProgress = () => {
    setUploadProgress(0)
    setUploadSpeed("")
    setUploadTimeLeft("")
    setIsStoringSong(false)
  }

  const finishTransfer = () => {
    setIsPreparingAudio(false)
    setTranslatingTags(false)
    setCompressSizes(null)
    setIsStoringSong(false)
    setUploadTimeLeft("")
    setUploadTagPreview(null)
  }

  return {
    isPreparingAudio, compressSizes, uploadProgress, uploadSpeed, uploadTimeLeft, isStoringSong,
    translatingTags, setTranslatingTags, uploadTagPreview, setUploadTagPreview,
    uploadViaApi, prepareUploadAudio, prepareUploadTags, clearPreparedAudio, clearPreparedSong,
    resetTransferProgress, finishTransfer,
  }
}
