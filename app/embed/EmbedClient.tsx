"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { useSearchParams } from "next/navigation"

import MusicRecommendation from "@/components/MusicRecommendation"
import { errorText, httpErrorMessage, readJsonBody } from "@/libs/errorText"

const HIDDEN_KEY = "music-recommendation-hidden"
const hiddenListeners = new Set<() => void>()
let hiddenInMemory = false

function readHidden() {
  if (hiddenInMemory) return true

  try {
    return window.localStorage.getItem(HIDDEN_KEY) === "1"
  } catch {
    return false
  }
}

function subscribeHidden(listener: () => void) {
  hiddenListeners.add(listener)
  return () => hiddenListeners.delete(listener)
}

function hideRecommendation() {
  hiddenInMemory = true

  try {
    window.localStorage.setItem(HIDDEN_KEY, "1")
  } catch {
    // A host page can block storage. This document still hides the pill.
  }

  hiddenListeners.forEach(listener => listener())
}

function dismissRecommendation() {
  hiddenInMemory = true
  hiddenListeners.forEach(listener => listener())
}

type SongStream = { url: string; expiresAt: number }

// /play signs an address for 1 hour and the pill can stay on a host page all day. Storage answers an expired address
// with HTTP 400 and JSON, which the browser reports as NotSupportedError "no supported source was found".
const RENEW_MIN_LEFT_MS = 10 * 60 * 1000

// null = the song is deleted or locked
async function requestSongStream(id: string, signal: AbortSignal): Promise<SongStream | null> {
  const response = await fetch(`/api/songs/${id}/play`, { signal, cache: "no-store" })
  if (response.status === 404 || response.status === 403) return null
  const body = await readJsonBody<{ url?: string; expires_at?: number }>(response, `Play song ${id}`)
  if (!body.url) throw new Error(`Play song ${id} returned no audio address.`)
  return { url: body.url, expiresAt: body.expires_at ?? 0 }
}

function useEmbedSong(
  requestedSongId: string, searchParams: ReturnType<typeof useSearchParams>,
  streamRef: React.RefObject<SongStream | null>, missingRef: React.RefObject<boolean>, markMissing: () => void,
  setSongId: React.Dispatch<React.SetStateAction<string>>, setTrack: React.Dispatch<React.SetStateAction<string>>,
  setTrackHref: React.Dispatch<React.SetStateAction<string>>, setPlayError: React.Dispatch<React.SetStateAction<string>>,
) {
  const tags = searchParams.get("tags")?.trim() ?? ""

  useEffect(() => {
    const controller = new AbortController()
    missingRef.current = false

    const applySong = (id: string, title: string, href = "") => {
      setSongId(id)
      setTrack(title)
      setTrackHref(href)
    }

    const fail = (error: unknown) => {
      if (missingRef.current) return
      setPlayError(errorText(error))
    }

    const rememberStream = (id: string) => {
      streamRef.current = null

      requestSongStream(id, controller.signal)
        .then(stream => {
          if (stream) streamRef.current = stream
          else markMissing()
        })
        .catch(error => {
          if (error instanceof Error && error.name === "AbortError") return
          fail(error)
        })
    }

    if (/^\d+$/.test(requestedSongId)) {
      rememberStream(requestedSongId)

      fetch(`/api/songs/${requestedSongId}`, { signal: controller.signal, cache: "no-store" })
        .then(async response => {
          const bodyText = await response.text()

          if (!response.ok) {
            if (response.status === 404 || response.status === 403) {
              markMissing()
              return
            }

            throw new Error(httpErrorMessage({
              action: `Song ${requestedSongId}`,
              status: response.status,
              statusText: response.statusText,
              url: response.url,
              bodyText,
              contentType: response.headers.get("content-type") ?? "",
            }))
          }

          const body = JSON.parse(bodyText) as { song?: { title?: string; author?: string; href?: string } }
          const title = body.song?.title?.trim() || "Song"
          const author = body.song?.author?.trim()
          applySong(requestedSongId, author ? `${author} — ${title}` : title, body.song?.href ?? "")
        })
        .catch(error => {
          if (error instanceof Error && error.name === "AbortError") return
          fail(error)
        })

      return () => controller.abort()
    }

    const parameters = new URLSearchParams({ limit: "1" })
    if (tags) parameters.set("tags", tags)

    fetch(`/api/recommendations?${parameters.toString()}`, { signal: controller.signal })
      .then(async response => {
        const bodyText = await response.text()

        if (!response.ok) {
          throw new Error(httpErrorMessage({
            action: "Music recommendation",
            status: response.status,
            statusText: response.statusText,
            url: response.url,
            bodyText,
            contentType: response.headers.get("content-type") ?? "",
          }))
        }

        const body = JSON.parse(bodyText) as { items?: { id: string; title: string; author: string; href?: string }[] }
        const item = body.items?.[0]

        if (!item) {
          setTrack("Add songId to the iframe address")
          setTrackHref("")
          return
        }

        let href = ""

        if (item.href) {
          const url = new URL(item.href, window.location.origin)
          url.searchParams.set("songId", String(item.id))
          href = `${url.pathname}${url.search}`
        }

        applySong(String(item.id), item.author ? `${item.author} — ${item.title}` : item.title, href)
        rememberStream(String(item.id))
      })
      .catch(error => {
        if (error instanceof Error && error.name === "AbortError") return
        fail(error)
      })

    return () => controller.abort()
  }, [requestedSongId, tags, streamRef, missingRef, markMissing, setSongId, setTrack, setTrackHref, setPlayError])
}

function useEmbedControls() {
  const searchParams = useSearchParams()
  const requestedSongId = searchParams.get("songId")?.trim() ?? ""
  const hidden = useSyncExternalStore(subscribeHidden, readHidden, () => false)
  const [songId, setSongId] = useState(requestedSongId)
  const [track, setTrack] = useState(requestedSongId ? "Song" : "Music recommendation")
  const [trackHref, setTrackHref] = useState("")
  const [isPlaying, setIsPlaying] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [playError, setPlayError] = useState("")
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const streamRef = useRef<SongStream | null>(null)
  const startRef = useRef<AbortController | null>(null)
  const missingRef = useRef(false)
  const persistCloseRef = useRef(false)

  const markMissing = useCallback(() => {
    missingRef.current = true
    setTrack("Song not found")
    setTrackHref("")
    setPlayError("")
  }, [])

  // the host page sees only the iframe's box, never what is drawn inside - emptied, that box still covers the host's
  // corner and takes every click there, so the host removes it on this message.
  // DEPENDS ON: outreach-tool's useAutoUpdateMusicRecommendationShown.ts
  useEffect(() => {
    if (hidden && window.parent !== window) window.parent.postMessage({ type: "musicRecommendationHidden" }, "*")
  }, [hidden])

  useEmbedSong(requestedSongId, searchParams, streamRef, missingRef, markMissing, setSongId, setTrack, setTrackHref, setPlayError)

  // aborting the start keeps a song from playing after a pause or a close that came while its address was on the way
  const stopPlay = () => {
    startRef.current?.abort()
    startRef.current = null
    audioRef.current?.pause()
    setIsPlaying(false)
  }

  const startPlay = async (audio: HTMLAudioElement, signal: AbortSignal) => {
    const isRenewed = !streamRef.current || streamRef.current.expiresAt - Date.now() < RENEW_MIN_LEFT_MS

    if (isRenewed) {
      const stream = await requestSongStream(songId, signal)
      if (signal.aborted) return

      if (!stream) {
        markMissing()
        setIsPlaying(false)
        return
      }

      streamRef.current = stream
    }

    if (streamRef.current && (isRenewed || !audio.src)) {
      const position = audio.ended ? 0 : audio.currentTime
      audio.src = streamRef.current.url
      if (position) audio.currentTime = position
    }

    await audio.play()
  }

  const playSong = async (audio: HTMLAudioElement) => {
    const start = new AbortController()
    startRef.current = start
    setPlayError("")
    setIsPlaying(true)

    try {
      await startPlay(audio, start.signal)
    } catch (error) {
      if (start.signal.aborted) return
      // the next click asks /play for a new address
      if (error instanceof Error && error.name === "NotSupportedError") streamRef.current = null
      setIsPlaying(false)
      setPlayError(errorText(error))
    } finally {
      if (startRef.current === start) startRef.current = null
    }
  }

  // a 2 hour song outlives its 1 hour address - an expired one gets renewed and the song goes on from the same second
  const handleAudioError = (audio: HTMLAudioElement) => {
    if (startRef.current || audio.paused) return

    if (streamRef.current && streamRef.current.expiresAt <= Date.now()) {
      void playSong(audio)
      return
    }

    streamRef.current = null
    audio.pause()
    setIsPlaying(false)
    setPlayError(`Song ${songId} stopped. ${audio.error?.message || "The audio did not arrive."} code ${audio.error?.code ?? 0}.`)
  }

  const togglePlay = async () => {
    if (missingRef.current) return
    if (!/^\d+$/.test(songId)) return
    const audio = audioRef.current ?? new Audio()
    audioRef.current = audio
    audio.onended = () => setIsPlaying(false)
    audio.onerror = () => handleAudioError(audio)

    if (startRef.current || (audio.src && !audio.paused)) {
      stopPlay()
      return
    }

    await playSong(audio)
  }

  const handleClose = () => {
    stopPlay()
    persistCloseRef.current = false
    setLeaving(true)
    window.setTimeout(() => dismissRecommendation(), 500)
  }

  return { hidden, track, trackHref, isPlaying, leaving, setLeaving, playError, persistCloseRef, togglePlay, handleClose }
}

export default function EmbedClient() {
  const { hidden, track, trackHref, isPlaying, leaving, setLeaving, playError, persistCloseRef, togglePlay, handleClose } = useEmbedControls()
  if (hidden) return null

  return (
    <div className="flex h-full w-full items-end justify-end bg-transparent px-3 pb-3 pt-4">
      <div
        className={`w-full min-w-0 max-w-full ${leaving ? "animate-slide-out-right" : "animate-slide-in-right"}`}
        onAnimationEnd={() => {
          if (!leaving) return

          if (persistCloseRef.current) hideRecommendation()
          else dismissRecommendation()
        }}>
        <MusicRecommendation
          track={track}
          trackHref={trackHref}
          isPlaying={isPlaying}
          onTogglePlay={() => togglePlay()}
          onClose={handleClose}
          onNeverShowAgainChange={isChecked => {
            if (!isChecked) return
            persistCloseRef.current = true
            setLeaving(true)
            window.setTimeout(() => hideRecommendation(), 500)
          }}
        />
        {playError && <p className="mt-2 max-w-sm text-xs text-white">{playError}</p>}
      </div>
    </div>
  )
}
