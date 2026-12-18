"use client"

import { useEffect, useRef } from "react"

import { Song } from "@/types"
import { useUser } from "@/app/providers/UserProvider"
import supabaseClient from "@/libs/supabaseClient"

import useSongPlayUrl from "./useSongPlayUrl"
import usePlayer from "./usePlayer"
import usePlayerProgress from "./usePlayerProgress"

interface PlaybackSoundLike {
  duration: () => number
}

interface UsePreloadNextTrackParams {
  currentSong: Song
  isPlaying: boolean
  sound: PlaybackSoundLike | null
  getPosition: () => number | number[]
}

const PRELOAD_THRESHOLD = 0.8
const PLAY_RECORD_THRESHOLD = 0.5
const PROGRESS_POLL_INTERVAL_MS = 400

const usePreloadNextTrack = ({ currentSong, isPlaying, sound, getPosition }: UsePreloadNextTrackParams) => {
  const {
    ids,
    songs,
    activeId,
    preloadedSongId,
    isPlaying: isPlayingInStore,
    setPreloadedSongId,
  } = usePlayer()

  const { user } = useUser()

  const preloadAudioRef = useRef<HTMLAudioElement | null>(null)
  const preloadTargetIdRef = useRef<string | undefined>(undefined)
  const hasRecordedPlayRef = useRef(false)

  const currentIndex = ids.findIndex(id => id === activeId)
  const nextSongId = currentIndex >= 0 ? ids[currentIndex + 1] : undefined
  const nextSong = nextSongId ? songs.find(song => song.id === nextSongId) : undefined
  const { url: nextSongUrl } = useSongPlayUrl(preloadedSongId === nextSongId ? nextSong : undefined)

  const unloadPreloadedTrack = () => {
    const preloadedAudio = preloadAudioRef.current

    if (preloadedAudio) {
      preloadedAudio.pause()
      preloadedAudio.removeAttribute("src")
      preloadedAudio.load()
    }

    preloadAudioRef.current = null
    preloadTargetIdRef.current = undefined
  }

  useEffect(() => {
    usePlayerProgress.getState().setProgress(0)
    setPreloadedSongId(undefined)
    hasRecordedPlayRef.current = false
  }, [currentSong.id, setPreloadedSongId])

  useEffect(() => {
    if (!nextSongId) {
      setPreloadedSongId(undefined)
      unloadPreloadedTrack()
      return
    }

    if (preloadTargetIdRef.current && preloadTargetIdRef.current !== nextSongId) {
      unloadPreloadedTrack()
    }

    if (preloadedSongId && preloadedSongId !== nextSongId) {
      setPreloadedSongId(undefined)
    }
  }, [nextSongId, preloadedSongId, setPreloadedSongId])

  useEffect(() => {
    if ((!isPlaying && !isPlayingInStore) || !sound) {
      return
    }

    const syncProgress = () => {
      const duration = sound.duration()
      const seek = getPosition()
      const safeSeek = typeof seek === "number" ? seek : 0

      if (!duration) {
        return
      }

      const nextProgress = Math.max(0, Math.min(1, safeSeek / duration))
      usePlayerProgress.getState().setProgress(nextProgress)

      if (nextProgress >= PRELOAD_THRESHOLD && nextSongId && preloadedSongId !== nextSongId) {
        setPreloadedSongId(nextSongId)
      }

      if (nextProgress >= PLAY_RECORD_THRESHOLD && !hasRecordedPlayRef.current && user) {
        hasRecordedPlayRef.current = true
        supabaseClient.from("song_plays").insert({ song_id: Number(currentSong.id), user_id: user.id })
      }
    }

    syncProgress()

    const intervalId = window.setInterval(syncProgress, PROGRESS_POLL_INTERVAL_MS)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [currentSong.id, getPosition, isPlaying, isPlayingInStore, nextSongId, preloadedSongId, setPreloadedSongId, sound, user])

  useEffect(() => {
    if (!nextSongId || !nextSongUrl || preloadedSongId !== nextSongId) {
      return
    }

    if (preloadTargetIdRef.current === nextSongId && preloadAudioRef.current) {
      return
    }

    unloadPreloadedTrack()

    console.log("[player] preloading next song", nextSongId)
    const preloadedAudio = new Audio()
    preloadedAudio.preload = "auto"
    preloadedAudio.src = nextSongUrl
    preloadedAudio.load()

    preloadAudioRef.current = preloadedAudio
    preloadTargetIdRef.current = nextSongId
  }, [nextSongId, nextSongUrl, preloadedSongId])

  useEffect(
    () => () => {
      unloadPreloadedTrack()
    },
    [],
  )
}

export default usePreloadNextTrack
