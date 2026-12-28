"use client"

import useSound from "use-sound"
import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { BsPauseFill, BsPlayFill, BsSkipStartFill } from "react-icons/bs"
import { HiSpeakerWave, HiSpeakerXMark } from "react-icons/hi2"
import { AiFillStepBackward, AiFillStepForward, AiOutlineLoading3Quarters } from "react-icons/ai"
import { FiRepeat } from "react-icons/fi"
import { TbRepeatOnce } from "react-icons/tb"
import { RiGooglePlayLine } from "react-icons/ri"

import { Song } from "@/types"
import { useHotkey } from "@/hooks/useHotkey"
import usePlayOnPhone from "@/hooks/usePlayOnPhone"
import usePlayer from "@/hooks/usePlayer"
import usePlayerProgress from "@/hooks/usePlayerProgress"
import usePreloadNextTrack from "@/hooks/usePreloadNextTrack"
import { audioFailureDetail, probeAudioAddress, publicAudioAddress } from "@/libs/audioFailureText"
import { nextAudioFailureStep } from "@/libs/playerAudioFailure"
import { playbackStep, trackFinished } from "@/libs/playerTrackEnd"
import toast from "react-hot-toast"

const volumeStorageKey = "player-volume"

function readSavedVolume(): number {
  if (typeof window === "undefined") return 1

  try {
    const stored = window.localStorage.getItem(volumeStorageKey)
    if (!stored) return 1
    const volume = JSON.parse(stored)?.state?.volume
    return typeof volume === "number" && Number.isFinite(volume) ? volume : 1
  } catch {
    return 1
  }
}

function saveVolume(volume: number): void {
  if (typeof window === "undefined") return

  try {
    window.localStorage.setItem(volumeStorageKey, JSON.stringify({ state: { volume }, version: 0 }))
  } catch {
    // Volume remains available for the current player when browser storage is blocked.
  }
}

import { NextSongIcon } from "./PlayerAdvanceIcons"
import AddToPlaylistButton from "./AddToPlaylistButton"
import LikeButton from "./LikeButton"
import MediaItem from "./MediaItem"
import Slider from "./Slider"

interface PlayerContentProps {
  song: Song
  songUrl: string
  expiresAt?: number
  onRefreshUrl: () => void
}

interface HowlWithHtml5Nodes {
  _sounds?: Array<{
    _id?: number
    _node?: unknown
    _paused?: boolean
  }>
}

const STALL_RECOVERY_DELAY_MS = 5_000
const MAX_STALL_RECOVERY_ATTEMPTS = 3
const MAX_AUDIO_SKIPS = 3
const openAttemptsBySong = new Map<string, number>()
let skippedInARow = 0
const SEEK_STEP_SECONDS = 5
const SEEK_REPEAT_INTERVAL_MS = 150
const SHIFT_MODIFIER: Array<"shift"> = ["shift"]

type PlayerSound = ReturnType<typeof useSound>[1]["sound"]
type KeyboardSeek = { key: SeekKey; position: number; lastStepAt: number }
type SeekKey = "ArrowLeft" | "ArrowRight"

const setMediaPlaybackState = (playbackState: "playing" | "paused") => {
  if (!("mediaSession" in navigator)) return
  navigator.mediaSession.playbackState = playbackState
}

const getHtml5AudioNode = (sound: unknown, soundId?: number | null) => {
  const sounds = (sound as HowlWithHtml5Nodes | null)?._sounds
  if (!sounds?.length) return null

  const activeSound = sounds.find(candidate => candidate._id === soundId) ?? sounds.find(candidate => !candidate._paused) ?? sounds[0]
  return activeSound._node instanceof HTMLAudioElement ? activeSound._node : null
}

function usePlayerVolume() {
  const [volume, setVolumeState] = useState(readSavedVolume)
  const setVolume = useCallback((nextVolume: number) => {
    setVolumeState(nextVolume)
    saveVolume(nextVolume)
  }, [])

  const toggleMute = () => {
    if (volume === 0) setVolume(1)
    else setVolume(0)
  }

  return { volume, setVolume, toggleMute }
}

function usePlayerKeyboardSeek({
  keyboardSeekRef, soundRef, seekCurrentSound, clearKeyboardSeek, commitSeek, onPlayNext, onPlayPrevious,
}: {
  keyboardSeekRef: RefObject<KeyboardSeek | null>
  soundRef: RefObject<PlayerSound | null>
  seekCurrentSound: () => unknown
  clearKeyboardSeek: () => void
  commitSeek: (target: number, duration: number) => void
  onPlayNext: () => void
  onPlayPrevious: () => void
}) {
  const previewKeyboardSeek = (key: SeekKey) => {
    const pending = keyboardSeekRef.current
    const now = performance.now()
    if (pending?.key === key && now - pending.lastStepAt < SEEK_REPEAT_INTERVAL_MS) return

    const duration = soundRef.current?.duration()
    if (!duration || !Number.isFinite(duration) || duration <= 0) return
    const currentPosition = pending?.position ?? seekCurrentSound()
    if (typeof currentPosition !== "number" || !Number.isFinite(currentPosition)) return

    const step = key === "ArrowRight" ? SEEK_STEP_SECONDS : -SEEK_STEP_SECONDS
    const position = Math.max(0, Math.min(duration, currentPosition + step))
    keyboardSeekRef.current = { key, position, lastStepAt: now }
    usePlayerProgress.getState().setSeekPreview(position / duration)
  }

  // Howler pauses and restarts the HTML5 stream on seek. Apply the accumulated target once on release.
  useEffect(() => {
    const finishKeyboardSeek = (event: KeyboardEvent) => {
      const pending = keyboardSeekRef.current
      if (!pending || event.key !== pending.key) return

      const duration = soundRef.current?.duration()

      if (!duration || !Number.isFinite(duration) || duration <= 0) {
        clearKeyboardSeek()
        return
      }

      commitSeek(pending.position, duration)
    }

    document.addEventListener("keyup", finishKeyboardSeek, true)
    window.addEventListener("blur", clearKeyboardSeek)
    return () => {
      document.removeEventListener("keyup", finishKeyboardSeek, true)
      window.removeEventListener("blur", clearKeyboardSeek)
      clearKeyboardSeek()
    }
  }, [clearKeyboardSeek, commitSeek, keyboardSeekRef, soundRef])

  useHotkey({ hotkey: "ArrowRight", ignoreInputs: true, onKeyPressFn: () => previewKeyboardSeek("ArrowRight") })
  useHotkey({ hotkey: "ArrowLeft", ignoreInputs: true, onKeyPressFn: () => previewKeyboardSeek("ArrowLeft") })
  useHotkey({ hotkey: "ArrowRight", modifiers: SHIFT_MODIFIER, ignoreInputs: true, onKeyPressFn: onPlayNext })
  useHotkey({ hotkey: "ArrowLeft", modifiers: SHIFT_MODIFIER, ignoreInputs: true, onKeyPressFn: onPlayPrevious })
}

function usePlayerMediaSession({
  song, soundRef, seekCurrentSound, postNowPlayingRef, isPlayingRef, onPlayNext, onPlayPrevious,
}: {
  song: Pick<Song, "title" | "author">
  soundRef: RefObject<PlayerSound | null>
  seekCurrentSound: (position: number) => unknown
  postNowPlayingRef: RefObject<(playing: boolean) => void>
  isPlayingRef: RefObject<boolean>
  onPlayNext: () => void
  onPlayPrevious: () => void
}) {
  // Stable refs for mediaSession next/previous handlers
  const onPlayNextRef = useRef(onPlayNext)
  const onPlayPreviousRef = useRef(onPlayPrevious)
  useEffect(() => { onPlayNextRef.current = onPlayNext }, [onPlayNext])
  useEffect(() => { onPlayPreviousRef.current = onPlayPrevious }, [onPlayPrevious])

  // Register mediaSession handlers once. Next and previous read from refs so they use the current functions.
  // Play and pause call requestPlaybackCommand, the same path as the Play button.
  // Player.tsx only handles Space, F10, Escape and F8, so those keys do not run these actions as well.
  useEffect(() => {
    if (!("mediaSession" in navigator)) return

    navigator.mediaSession.setActionHandler("play", () => {
      usePlayer.getState().requestPlaybackCommand("play")
    })

    navigator.mediaSession.setActionHandler("pause", () => {
      usePlayer.getState().requestPlaybackCommand("pause")
    })

    navigator.mediaSession.setActionHandler("previoustrack", () => onPlayPreviousRef.current())
    navigator.mediaSession.setActionHandler("nexttrack", () => onPlayNextRef.current())

    navigator.mediaSession.setActionHandler("seekto", ({ seekTime }) => {
      if (seekTime === undefined) return
      if (!soundRef.current?.duration()) return
      seekCurrentSound(seekTime)
      postNowPlayingRef.current(isPlayingRef.current)
    })

    return () => {
      navigator.mediaSession.setActionHandler("play", null)
      navigator.mediaSession.setActionHandler("pause", null)
      navigator.mediaSession.setActionHandler("previoustrack", null)
      navigator.mediaSession.setActionHandler("nexttrack", null)
      navigator.mediaSession.setActionHandler("seekto", null)
    }
  }, [isPlayingRef, postNowPlayingRef, seekCurrentSound, soundRef])

  // Update metadata when song changes so Chrome mini-player shows the correct track
  useEffect(() => {
    if (!("mediaSession" in navigator)) return
    navigator.mediaSession.metadata = new MediaMetadata({
      title: song.title,
      artist: song.author,
    })
  }, [song.title, song.author])
}

function useTrackPlayback({ song, songUrl, expiresAt, onRefreshUrl }: PlayerContentProps) {
  const {
    activeId,
    isPlaying,
    isLoading,
    playbackCommand,
    playbackCommandId,
    seek: seekValue,
    seekId,
    repeatMode,
    startPlayback,
    requestPlaybackCommand,
    markPlaybackPaused,
    setRepeatMode,
    setSavedPosition,
  } = usePlayer()

  const { volume, setVolume, toggleMute } = usePlayerVolume()
  const [isBuffering, setIsBuffering] = useState(false)

  const repeatsThisSong = repeatMode === "one"

  // Ref so mediaSession seekto handler always has the latest Howl instance
  const soundRef = useRef<PlayerSound>(null)
  const activeSoundIdRef = useRef<number | null>(null)
  const isPlayingRef = useRef(false)
  const isBufferingRef = useRef(false)
  const isRecoveringRef = useRef(false)
  const playRequestPendingRef = useRef(false)
  const loadFailedRef = useRef(false)
  const resumeOnRecoveryRef = useRef(false)
  const ignoredPauseEventsRef = useRef(0)
  const recoveryAttemptsRef = useRef(0)
  const recoveryTimerRef = useRef<number | null>(null)
  const nativeAudioRef = useRef<HTMLAudioElement | null>(null)
  const recoverStalledPlaybackRef = useRef<() => void>(() => {})
  const handleEndRef = useRef<() => void>(() => {})
  const failSongRef = useRef<(err: unknown) => void>(() => {})
  const hasStartedRef = useRef(false)
  const endHandledRef = useRef(false)
  const lastNativePositionRef = useRef(-1)
  const suppressRestartRef = useRef(false)
  const sameSongReplayRef = useRef(false)
  const keyboardSeekRef = useRef<KeyboardSeek | null>(null)

  const clearKeyboardSeek = useCallback(() => {
    if (!keyboardSeekRef.current) return
    keyboardSeekRef.current = null
    usePlayerProgress.getState().setSeekPreview(null)
  }, [])

  const seekCurrentSound = useCallback((position?: number) => {
    const currentSound = soundRef.current
    if (!currentSound) return 0
    const soundId = activeSoundIdRef.current
    if (position === undefined) return soundId === null ? currentSound.seek() : currentSound.seek(soundId)

    if (typeof position === "number" && Number.isFinite(position)) {
      clearKeyboardSeek()
      suppressRestartRef.current = true
      lastNativePositionRef.current = position
    }

    return soundId === null ? currentSound.seek(position) : currentSound.seek(position, soundId)
  }, [clearKeyboardSeek])

  // ?playOnPhone=1 - outreach-tool's music panel plays this song on a phone; see hooks/usePlayOnPhone.ts
  const { postNowPlaying, volumeForHowl } = usePlayOnPhone({
    song,
    songUrl,
    expiresAt,
    getPositionSec: () => {
      const position = seekCurrentSound()
      return typeof position === "number" && Number.isFinite(position) ? position : 0
    },
    getDurationSec: () => {
      const duration = soundRef.current?.duration()
      return typeof duration === "number" && Number.isFinite(duration) ? duration : 0
    },
  })
  // the Howl keeps its callbacks from creation - read the latest postNowPlaying through a ref (same as handleEndRef)
  const postNowPlayingRef = useRef(postNowPlaying)

  useEffect(() => {
    postNowPlayingRef.current = postNowPlaying
  }, [postNowPlaying])

  const playSound = useCallback(() => {
    const currentSound = soundRef.current
    const wantsPlayback = usePlayer.getState().playbackCommand === "play"
    if (!wantsPlayback) return
    if (!currentSound || currentSound.playing() || playRequestPendingRef.current) return

    // an ended song leaves the Howl in its last 0.45 s - a play from there ends again at once, so it starts from 0
    const position = seekCurrentSound()
    const isAtSongEnd = typeof position === "number" && position > 0 && trackFinished(currentSound.duration(), position, false)
    if (isAtSongEnd) seekCurrentSound(0)
    if (endHandledRef.current || isAtSongEnd) sameSongReplayRef.current = true
    playRequestPendingRef.current = true

    if (activeSoundIdRef.current === null) currentSound.play()
    else currentSound.play(activeSoundIdRef.current)
  }, [seekCurrentSound])

  const clearRecoveryTimer = useCallback(() => {
    if (recoveryTimerRef.current === null) return
    window.clearTimeout(recoveryTimerRef.current)
    recoveryTimerRef.current = null
  }, [])

  const markPlaybackHealthy = useCallback(() => {
    clearRecoveryTimer()
    isBufferingRef.current = false
    isRecoveringRef.current = false
    recoveryAttemptsRef.current = 0
    setIsBuffering(false)
  }, [clearRecoveryTimer])

  const recordPaused = useCallback(() => {
    markPlaybackHealthy()
    playRequestPendingRef.current = false
    isPlayingRef.current = false
    markPlaybackPaused()
    setMediaPlaybackState("paused")
    postNowPlayingRef.current(false)
  }, [markPlaybackHealthy, markPlaybackPaused])

  const pausePlayback = useCallback(() => {
    const currentSound = soundRef.current
    const shouldPause = playRequestPendingRef.current || currentSound?.playing()
    recordPaused()
    if (shouldPause) currentSound?.pause(activeSoundIdRef.current ?? undefined)
  }, [recordPaused])

  const refreshAudioForRecovery = useCallback(() => {
    resumeOnRecoveryRef.current = true
    onRefreshUrl()
  }, [onRefreshUrl])

  const scheduleStallRecovery = useCallback(() => {
    clearRecoveryTimer()
    recoveryTimerRef.current = window.setTimeout(
      () => recoverStalledPlaybackRef.current(),
      STALL_RECOVERY_DELAY_MS,
    )
  }, [clearRecoveryTimer])

  const markPlaybackStalled = useCallback(() => {
    if (!isPlayingRef.current) return
    if (isBufferingRef.current) return
    isBufferingRef.current = true
    setIsBuffering(true)
    scheduleStallRecovery()
  }, [scheduleStallRecovery])

  // A headphone disconnect or an audio-focus change pauses the <audio> element and sends no mediaSession action.
  // Pause the Howl as well, so its onpause updates the icon.
  // Stall recovery pauses the element on purpose, so skip that case.
  const syncExternalAudioPause = useCallback((event: Event) => {
    const audio = event.currentTarget
    if (!(audio instanceof HTMLAudioElement) || !audio.paused) return
    const currentSound = soundRef.current
    if (!currentSound?.playing()) return
    if (isRecoveringRef.current || isBufferingRef.current) return
    currentSound.pause(activeSoundIdRef.current ?? undefined)
  }, [])

  const noteNativePlayback = useCallback((event: Event) => {
    const audio = event.currentTarget
    if (!(audio instanceof HTMLAudioElement)) return
    audio.loop = false
    const position = audio.currentTime
    const previous = lastNativePositionRef.current
    const step = playbackStep({
      durationSec: audio.duration,
      positionSec: position,
      previousSec: previous,
      ended: audio.ended,
      paused: audio.paused,
      recovering: isRecoveringRef.current,
      seeking: suppressRestartRef.current,
    })

    if (Number.isFinite(position)) {
      if (suppressRestartRef.current) {
        if (Math.abs(position - previous) < 1.5) suppressRestartRef.current = false
      } else {
        lastNativePositionRef.current = position
      }
    }

    if (step === "advance") handleEndRef.current()
    else if (Number.isFinite(position) && position > 1) endHandledRef.current = false
  }, [])

  const detachNativeAudioListeners = useCallback(() => {
    const audio = nativeAudioRef.current
    if (!audio) return
    audio.removeEventListener("waiting", markPlaybackStalled)
    audio.removeEventListener("stalled", markPlaybackStalled)
    audio.removeEventListener("error", markPlaybackStalled)
    audio.removeEventListener("playing", markPlaybackHealthy)
    audio.removeEventListener("pause", syncExternalAudioPause)
    audio.removeEventListener("ended", noteNativePlayback)
    audio.removeEventListener("timeupdate", noteNativePlayback)
    nativeAudioRef.current = null
  }, [markPlaybackHealthy, markPlaybackStalled, noteNativePlayback, syncExternalAudioPause])

  const bindNativeAudioListeners = useCallback(() => {
    const audio = getHtml5AudioNode(soundRef.current, activeSoundIdRef.current)
    if (!audio || nativeAudioRef.current === audio) return

    detachNativeAudioListeners()
    audio.loop = false
    audio.addEventListener("waiting", markPlaybackStalled)
    audio.addEventListener("stalled", markPlaybackStalled)
    audio.addEventListener("error", markPlaybackStalled)
    audio.addEventListener("playing", markPlaybackHealthy)
    audio.addEventListener("pause", syncExternalAudioPause)
    audio.addEventListener("ended", noteNativePlayback)
    audio.addEventListener("timeupdate", noteNativePlayback)
    nativeAudioRef.current = audio
  }, [detachNativeAudioListeners, markPlaybackHealthy, markPlaybackStalled, noteNativePlayback, syncExternalAudioPause])

  const recoverStalledPlayback = useCallback(() => {
    const wantsPlayback = usePlayer.getState().playbackCommand === "play"
    if (!wantsPlayback) return
    if (!isBufferingRef.current || !isPlayingRef.current) return
    const earlyAudio = getHtml5AudioNode(soundRef.current, activeSoundIdRef.current)

    if (earlyAudio && trackFinished(earlyAudio.duration, earlyAudio.currentTime, earlyAudio.ended)) {
      markPlaybackHealthy()
      handleEndRef.current()
      return
    }

    if (!navigator.onLine) {
      scheduleStallRecovery()
      return
    }

    const currentSound = soundRef.current

    if (!currentSound) {
      scheduleStallRecovery()
      return
    }

    if (expiresAt && Date.now() >= expiresAt - 10_000) {
      const position = seekCurrentSound()
      if (typeof position === "number") setSavedPosition(position)
      refreshAudioForRecovery()
      return
    }

    const nativeAudio = getHtml5AudioNode(currentSound, activeSoundIdRef.current)
    const mediaLength = nativeAudio?.duration

    if (typeof mediaLength !== "number" || !Number.isFinite(mediaLength) || mediaLength <= 0) {
      // Chunked storage leaves the length open while bytes are still arriving.
      // Restarting the element drops those bytes, so a long track never becomes audible.
      scheduleStallRecovery()
      return
    }

    if (recoveryAttemptsRef.current >= MAX_STALL_RECOVERY_ATTEMPTS) {
      clearRecoveryTimer()
      isRecoveringRef.current = false
      currentSound.pause()
      failSongRef.current(new Error("the audio connection did not recover"))
      return
    }

    recoveryAttemptsRef.current += 1
    isRecoveringRef.current = true

    // The first retry goes through Howler so its paused/seek state stays in sync. If that retry is
    // already waiting for `canplaythrough`, only restart the native request on later attempts;
    // asking Howler to play again while its play lock is active would stack queued play commands.
    if (recoveryAttemptsRef.current > 1) {
      getHtml5AudioNode(currentSound, activeSoundIdRef.current)?.load()
      scheduleStallRecovery()
      return
    }

    ignoredPauseEventsRef.current += 1

    const currentPosition = seekCurrentSound()
    currentSound.pause()
    const audio = getHtml5AudioNode(currentSound, activeSoundIdRef.current)

    const restorePosition = () => {
      if (typeof currentPosition === "number") seekCurrentSound(currentPosition)
    }

    if (audio) {
      audio.addEventListener("loadedmetadata", restorePosition, { once: true })
      audio.load()
    } else if (typeof currentPosition === "number") {
      seekCurrentSound(currentPosition)
    }

    if (activeSoundIdRef.current === null) currentSound.play()
    else currentSound.play(activeSoundIdRef.current)

    window.setTimeout(restorePosition, 0)
    window.setTimeout(bindNativeAudioListeners, 0)
    scheduleStallRecovery()
  }, [
    bindNativeAudioListeners,
    clearRecoveryTimer,
    scheduleStallRecovery,
    expiresAt,
    markPlaybackHealthy,
    refreshAudioForRecovery,
    seekCurrentSound,
    setSavedPosition,
  ])

  useEffect(() => {
    recoverStalledPlaybackRef.current = recoverStalledPlayback
  }, [recoverStalledPlayback])

  const playTrack = useCallback((id: string) => {
    const currentSound = soundRef.current
    const progressStore = usePlayerProgress.getState()
    const activeTrackId = String(activeId)
    const requestedTrackId = String(id)

    if (requestedTrackId === activeTrackId && currentSound) {
      seekCurrentSound(0)
      setSavedPosition(0)
      if (progressStore.progress !== 0) progressStore.setProgress(0)
      if (!currentSound.playing()) requestPlaybackCommand("play")
      return
    }

    startPlayback(id)
  }, [activeId, requestPlaybackCommand, seekCurrentSound, setSavedPosition, startPlayback])

  const onPlayNext = useCallback(() => {
    const state = usePlayer.getState()
    const queueIds = state.ids.map(id => String(id))
    const currentIndex = queueIds.indexOf(String(state.activeId ?? ""))
    if (currentIndex < 0) return
    const nextId = queueIds[currentIndex + 1]
    if (nextId) playTrack(nextId)
  }, [playTrack])

  const onPlayPrevious = useCallback(() => {
    const ids = usePlayer.getState().ids
    const currentIndex = ids.indexOf(activeId ?? "")
    if (currentIndex < 0 || ids.length === 0) return

    const previousIndex = currentIndex === 0 ? ids.length - 1 : currentIndex - 1
    playTrack(ids[previousIndex])
  }, [activeId, playTrack])

  const commitSeek = useCallback((target: number, duration: number) => {
    const position = Math.max(0, Math.min(duration, target))
    seekCurrentSound(position)
    setSavedPosition(position)
    usePlayerProgress.getState().setProgress(position / duration)
    postNowPlayingRef.current(isPlayingRef.current)
  }, [seekCurrentSound, setSavedPosition])

  usePlayerKeyboardSeek({
    keyboardSeekRef, soundRef, seekCurrentSound, clearKeyboardSeek, commitSeek, onPlayNext, onPlayPrevious,
  })

  const toggleAdvanceMode = () => setRepeatMode(repeatsThisSong ? "next" : "one")

  // useSound keeps the onend callback from Howl creation, so read current state through a ref.
  useEffect(() => {
    endHandledRef.current = false
    hasStartedRef.current = false
    lastNativePositionRef.current = -1
    suppressRestartRef.current = false
    sameSongReplayRef.current = false
  }, [song.id])

  const failCurrentSong = (err: unknown) => {
    const songId = String(song.id)
    const started = hasStartedRef.current || isPlayingRef.current || isBufferingRef.current || isRecoveringRef.current
    const state = usePlayer.getState()
    if (state.playbackCommand !== "play") return
    const queueIds = state.ids.map(id => String(id))
    const index = queueIds.indexOf(songId)
    const nextId = index >= 0 ? queueIds[index + 1] : undefined
    const openAttempts = openAttemptsBySong.get(songId) ?? 0
    const step = nextAudioFailureStep({
      urlNearExpiry: Boolean(expiresAt && Date.now() >= expiresAt - 10_000),
      started,
      recoveryAttempts: recoveryAttemptsRef.current,
      openAttempts,
      repeatOne: state.repeatMode === "one",
      hasNext: Boolean(nextId),
      skippedInARow,
      maxRecoveryAttempts: MAX_STALL_RECOVERY_ATTEMPTS,
      maxOpenAttempts: 1,
      maxSkips: MAX_AUDIO_SKIPS,
    })

    if (step === "refresh") {
      if (!started) openAttemptsBySong.set(songId, openAttempts + 1)
      const position = seekCurrentSound()
      if (typeof position === "number" && position > 0) setSavedPosition(position)
      refreshAudioForRecovery()
      return
    }

    const recoverPlayerState = usePlayer.getState()

    if (step === "recover") {
      console.warn("[player] recoverable media error for", songUrl, err)

      if (!isPlayingRef.current) {
        isPlayingRef.current = true
        if (recoverPlayerState.isPlaying === false) recoverPlayerState.setIsPlaying(true)
      }

      if (!isBufferingRef.current) markPlaybackStalled()
      return
    }

    recordPaused()

    const reportAudioFailure = (prefix: string) => {
      const audio = getHtml5AudioNode(soundRef.current, activeSoundIdRef.current)
      const address = audio?.currentSrc || songUrl
      const browserMessage = audio?.error?.message ?? ""
      void probeAudioAddress(address).then(probe => {
        toast.error(`${prefix} ${audioFailureDetail(err, {
          browserMessage,
          address: publicAudioAddress(address),
          probe,
        })}`, { duration: 12_000 })
      })
    }

    if (step === "skip" && nextId) {
      skippedInARow += 1
      openAttemptsBySong.delete(songId)
      startPlayback(nextId)
      reportAudioFailure(`Skipped "${song.title}".`)
      return
    }

    skippedInARow = 0
    reportAudioFailure(`Audio failed for "${song.title}".`)
  }

  useEffect(() => {
    failSongRef.current = failCurrentSong
  })

  useEffect(() => {
    handleEndRef.current = () => {
      if (endHandledRef.current) return
      const playerState = usePlayer.getState()
      if (String(playerState.activeId) !== String(song.id)) return
      if (playerState.playbackCommand !== "play") return
      endHandledRef.current = true
      const audio = nativeAudioRef.current

      if (audio) {
        audio.loop = false
        if (!audio.paused) audio.pause()
      }

      pausePlayback()

      if (playerState.repeatMode === "one") {
        playTrack(song.id)
        return
      }

      const queueIds = playerState.ids.map(id => String(id))
      const currentIndex = queueIds.indexOf(String(playerState.activeId ?? ""))
      const nextId = currentIndex >= 0 ? queueIds[currentIndex + 1] : undefined
      const currentSongId = String(song.id)
      if (nextId && nextId !== currentSongId) onPlayNext()
    }
  }, [onPlayNext, pausePlayback, playTrack, song.id])

  const [, { sound }] = useSound(songUrl, {
    volume: volumeForHowl(volume),
    format: [song.song_path?.toLowerCase().endsWith(".m4a") ? "mp4" : "mp3"],
    // html5: true streams via <audio> instead of decoding the whole file into Web Audio API memory.
    // Without it, large MP3s (>~10MB) fail with "Decoding audio data failed" in the browser.
    html5: true,
    onplay: (id: number) => {
      const state = usePlayer.getState()
      if (state.activeId !== song.id) return
      activeSoundIdRef.current = id

      if (state.playbackCommand !== "play") {
        pausePlayback()
        return
      }

      const position = seekCurrentSound()
      const replayingThisSong = sameSongReplayRef.current
      const repeatMode = state.repeatMode
      sameSongReplayRef.current = false

      if (
        !replayingThisSong &&
        !suppressRestartRef.current &&
        !isRecoveringRef.current &&
        repeatMode !== "one" &&
        typeof position === "number" &&
        position < 1 &&
        (endHandledRef.current || lastNativePositionRef.current >= 2)
      ) {
        playRequestPendingRef.current = false
        soundRef.current?.pause(id)
        if (!endHandledRef.current) handleEndRef.current()
        return
      }

      hasStartedRef.current = true
      openAttemptsBySong.delete(String(song.id))
      skippedInARow = 0
      playRequestPendingRef.current = false
      isPlayingRef.current = true
      const storeState = usePlayer.getState()
      if (storeState.isPlaying === false) storeState.setIsPlaying(true)
      setMediaPlaybackState("playing")
      const currentPlayerState = usePlayer.getState()
      if (currentPlayerState.isLoading === true) currentPlayerState.setIsLoading(false)
      window.setTimeout(bindNativeAudioListeners, 0)
      postNowPlayingRef.current(true)
    },
    onend: () => {
      handleEndRef.current()
    },
    onpause: () => {
      const activeIdAtPause = usePlayer.getState().activeId
      if (activeIdAtPause !== song.id) return

      if (ignoredPauseEventsRef.current > 0) {
        ignoredPauseEventsRef.current -= 1
        return
      }

      if (isBufferingRef.current || isRecoveringRef.current) return
      if (!isPlayingRef.current) return
      if (soundRef.current?.playing()) return
      recordPaused()
    },
    onloaderror: (_id: number, err: unknown) => {
      const activeIdAtLoadError = usePlayer.getState().activeId
      if (activeIdAtLoadError !== song.id) return
      loadFailedRef.current = true
      playRequestPendingRef.current = false
      console.error("[player] media error for", songUrl, err)
      failSongRef.current(err)
    },
    onplayerror: (_id: number, err: unknown) => {
      const activeIdAtPlayError = usePlayer.getState().activeId
      if (activeIdAtPlayError !== song.id) return
      playRequestPendingRef.current = false
      const errText = typeof err === "string" ? err : err instanceof Error ? err.message : ""
      const errName = err instanceof DOMException ? err.name : ""

      if (errName === "NotAllowedError" || errText.includes("user interaction")) {
        recordPaused()
        return
      }

      if (isRecoveringRef.current) {
        console.warn("[player] recovery play error for", songUrl, err)
        return
      }

      console.error("[player] play error for", songUrl, err)
      failSongRef.current(err)
    },
  })

  useEffect(() => {
    soundRef.current = sound ?? null
    bindNativeAudioListeners()
  }, [bindNativeAudioListeners, sound])

  useEffect(() => {
    const handleOnline = () => {
      if (!isBufferingRef.current) return
      clearRecoveryTimer()
      recoverStalledPlaybackRef.current()
    }

    const pauseOnPageExit = () => {
      const state = usePlayer.getState()
      if (state.activeId !== song.id) return
      resumeOnRecoveryRef.current = false
      pausePlayback()
    }

    window.addEventListener("online", handleOnline)
    window.addEventListener("pagehide", pauseOnPageExit)
    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("pagehide", pauseOnPageExit)
      clearRecoveryTimer()
      detachNativeAudioListeners()
    }
  }, [clearRecoveryTimer, detachNativeAudioListeners, pausePlayback, song.id])

  useEffect(() => {
    const progressStore = usePlayerProgress.getState()
    if (!sound && progressStore.progress !== 0) progressStore.setProgress(0)
  }, [sound])

  usePreloadNextTrack({ currentSong: song, isPlaying, sound, getPosition: seekCurrentSound })

  useEffect(() => {
    if (!sound) return

    return () => {
      playRequestPendingRef.current = false
      const pos = seekCurrentSound()
      const state = usePlayer.getState()

      if (state.activeId === song.id) {
        // an ended song has no position to come back to - its next play starts from 0
        if (typeof pos === "number" && pos > 0 && !trackFinished(sound.duration(), pos, false)) setSavedPosition(pos)
        const handledPlay = state.playbackCommand === "play" && state.playbackCommandId === state.handledPlaybackCommandId

        if (handledPlay && !resumeOnRecoveryRef.current) state.markPlaybackPaused()
        else {
          if (state.isPlaying === true) state.setIsPlaying(false)
          if (handledPlay) state.requestPlaybackCommand("play")
        }
      }

      resumeOnRecoveryRef.current = false
      if (soundRef.current === sound) soundRef.current = null
      activeSoundIdRef.current = null
      isPlayingRef.current = false
      sound.unload()
    }
  }, [seekCurrentSound, setSavedPosition, song.id, sound])

  usePlayerMediaSession({
    song, soundRef, seekCurrentSound, postNowPlayingRef, isPlayingRef, onPlayNext, onPlayPrevious,
  })

  // Read through refs below so a re-render that only gives one of these a new identity (e.g. `onRefreshUrl`)
  // does not re-run the effect - that re-run's cleanup used to cancel the queued pause/play for the same command,
  // and nothing retried it since claimPlaybackCommand had already marked the command handled. Space/F10/the Play
  // button then looked like they did nothing.
  const pausePlaybackRef = useRef(pausePlayback)
  const playSoundRef = useRef(playSound)
  const refreshAudioForRecoveryRef = useRef(refreshAudioForRecovery)
  const seekCurrentSoundRef = useRef(seekCurrentSound)
  const setSavedPositionRef = useRef(setSavedPosition)

  useEffect(() => {
    pausePlaybackRef.current = pausePlayback
    playSoundRef.current = playSound
    refreshAudioForRecoveryRef.current = refreshAudioForRecovery
    seekCurrentSoundRef.current = seekCurrentSound
    setSavedPositionRef.current = setSavedPosition
  })

  useEffect(() => {
    const savedPosition = usePlayer.getState().savedPosition
    if (activeId !== song.id || !sound || playbackCommandId === 0) return
    const claimed = usePlayer.getState().claimPlaybackCommand(playbackCommandId)
    if (!claimed) return

    if (playbackCommand === "pause") {
      let cancelled = false

      queueMicrotask(() => {
        const state = usePlayer.getState()
        if (cancelled || state.activeId !== song.id || state.playbackCommandId !== playbackCommandId) return
        pausePlaybackRef.current()
      })

      return () => { cancelled = true }
    }

    if (playbackCommand !== "play") return

    if (loadFailedRef.current) {
      const position = seekCurrentSoundRef.current()
      if (typeof position === "number" && position > 0) setSavedPositionRef.current(position)
      refreshAudioForRecoveryRef.current()
      return
    }

    let removeRestoreListener: (() => void) | undefined

    if (savedPosition > 0) {
      const restorePosition = () => {
        const state = usePlayer.getState()
        if (state.activeId !== song.id || state.playbackCommand !== "play" || state.playbackCommandId !== playbackCommandId) return
        seekCurrentSoundRef.current(savedPosition)
        setSavedPositionRef.current(0)
      }

      if (sound.playing()) restorePosition()
      else {
        sound.once("play", restorePosition)
        removeRestoreListener = () => { sound.off("play", restorePosition) }
      }
    }

    playSoundRef.current()
    return removeRestoreListener
  }, [activeId, playbackCommand, playbackCommandId, song.id, sound])

  useEffect(() => {
    if (activeId !== song.id || !sound || seekId === 0 || seekValue === undefined) return

    const applySeek = () => {
      const duration = sound.duration()
      if (!Number.isFinite(duration) || duration <= 0) return
      commitSeek(seekValue * duration, duration)
    }

    if (sound.duration() > 0) applySeek()
    else {
      sound.once("load", applySeek)
      return () => { sound.off("load", applySeek) }
    }
  }, [activeId, commitSeek, seekId, seekValue, sound, song.id])

  const handlePlay = () => {
    if (isLoading && !isPlayingRef.current) return
    requestPlaybackCommand(isPlayingRef.current ? "pause" : "play")
  }

  const onReplay = () => playTrack(song.id)

  return {
    isPlaying, isLoading, volume, setVolume, isBuffering, repeatsThisSong,
    onPlayNext, onPlayPrevious, toggleAdvanceMode, handlePlay, onReplay, toggleMute,
  }
}

const PlayerContent: React.FC<PlayerContentProps> = props => {
  const { song } = props
  const {
    isPlaying, isLoading, volume, setVolume, isBuffering, repeatsThisSong,
    onPlayNext, onPlayPrevious, toggleAdvanceMode, handlePlay, onReplay, toggleMute,
  } = useTrackPlayback(props)
  const PlayIcon = song.is_paid ? RiGooglePlayLine : BsPlayFill
  const Icon = isLoading || isBuffering ? AiOutlineLoading3Quarters : isPlaying ? BsPauseFill : PlayIcon
  const VolumeIcon = volume === 0 ? HiSpeakerXMark : HiSpeakerWave
  const repeatLabel = repeatsThisSong ? "This song repeats" : "Next song will play"

  return (
    <div className="flex h-full w-full">
      {/* Left: Song info. min-w-0 keeps a long title and author inside this column, so they ellipsize before the
          playlist and like icons. Below md it takes the space left of the play button (flex-1) - a fixed 30% column
          let the author run under the play button and the play button cover the like icon on a phone. */}
      <div className="flex min-w-0 flex-1 justify-start overflow-hidden md:w-[30%] md:flex-none">
        <div className="flex w-full min-w-0 items-center gap-x-1 md:gap-x-4">
          <div className="min-w-0 flex-1 overflow-hidden">
            <MediaItem data={song} compactOnMobile />
          </div>
          <div className="flex shrink-0 items-center gap-x-1 md:gap-x-4">
            <AddToPlaylistButton song={song} />
            <LikeButton songId={song.id} size={22} />
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 pl-1 md:flex-1 md:justify-center md:gap-x-6 md:pl-0">
        <AiFillStepBackward
          onClick={onPlayPrevious}
          size={30}
          className="hidden text-neutral-400 cursor-pointer hover:text-neon transition md:block"
        />
        <BsSkipStartFill
          onClick={onReplay}
          size={24}
          className="hidden text-neutral-400 cursor-pointer hover:text-neon transition md:block"
          title="Replay from start"
        />
        <button type="button" onClick={toggleAdvanceMode} aria-label="Repeat current song" aria-pressed={repeatsThisSong}
          title={repeatLabel}
          className={`relative grid h-10 w-10 place-items-center rounded-full transition md:hidden ${repeatsThisSong ? "text-neon" : "text-neutral-400"}`}>
          {repeatsThisSong ? <TbRepeatOnce size={22} aria-hidden="true" /> : <FiRepeat size={22} aria-hidden="true" />}
        </button>
        <button
          type="button"
          aria-label={isPlaying ? "Pause" : "Play"}
          onClick={handlePlay}
          className="h-10 w-10 shrink-0 flex items-center justify-center rounded-full bg-neon p-1 cursor-pointer shadow-neon-sm hover:bg-neon-strong hover:shadow-neon transition">
          <Icon size={38} className={isLoading || isBuffering ? "animate-spin text-black" : "text-black"} />
        </button>
        <AiFillStepForward
          onClick={onPlayNext}
          size={30}
          className="hidden text-neutral-400 cursor-pointer hover:text-neon transition md:block"
        />
        <button
          type="button"
          onClick={toggleAdvanceMode}
          title={repeatLabel}
          aria-label="Repeat current song"
          aria-pressed={repeatsThisSong}
          className={`hidden h-8 w-12 cursor-pointer place-items-center border-0 bg-transparent p-0 transition md:grid ${repeatsThisSong ? "text-neon drop-shadow-[0_0_4px_rgba(74,222,128,0.3)]" : "text-neutral-400 hover:text-neon"}`}>
          {repeatsThisSong ? <TbRepeatOnce size={24} aria-hidden="true" /> : <NextSongIcon />}
        </button>
      </div>

      {/* Right: Volume */}
      <div className="hidden md:flex w-[30%] justify-end">
        <div className="flex items-center gap-x-2 w-[120px]">
          <VolumeIcon onClick={toggleMute} className="cursor-pointer text-neutral-400 hover:text-neon transition" size={34} />
          <Slider value={volume} onChange={value => setVolume(value)} />
        </div>
      </div>
    </div>
  )
}

export default PlayerContent
