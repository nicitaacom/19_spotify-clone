import { create } from "zustand"

import { Song } from "@/types"

import usePlayerProgress from "@/store/usePlayerProgress"

type RepeatMode = "next" | "one"

const repeatPreferenceKey = "player-repeat-mode"

function readRepeatMode(): RepeatMode {
  if (typeof window === "undefined") return "next"

  try {
    const storedMode = window.localStorage.getItem(repeatPreferenceKey)
    return storedMode === "one" ? "one" : "next"
  } catch {
    return "next"
  }
}

interface PlayerStore {
  songs: Song[]
  ids: string[]
  activeId?: string
  activeSong?: Song
  setActiveSong: (song?: Song) => void

  isLoading: boolean
  setIsLoading: (isLoading: boolean) => void

  isPlaying: boolean
  setIsPlaying: (isPlaying: boolean) => void

  preloadedSongId?: string
  setPreloadedSongId: (songId?: string) => void

  playbackCommand?: "play" | "pause"
  playbackCommandId: number
  handledPlaybackCommandId: number
  seek?: number
  seekId: number
  repeatMode: RepeatMode
  setRepeatMode: (mode: RepeatMode) => void

  savedPosition: number
  setSavedPosition: (pos: number) => void

  sourcePlaylistId?: string
  startPlayback: (id: string, songs?: Song[], playlistId?: string, autoplay?: boolean) => void
  markPlaybackPaused: () => void
  togglePlayback: () => void
  stopPlayback: () => void
  requestPlaybackCommand: (command: "play" | "pause") => void
  claimPlaybackCommand: (id: number) => boolean
  requestSeek: (seek: number) => void
  removeSong: (id: string) => void
  reset: () => void
}

const usePlayer = create<PlayerStore>((set, get) => ({
  songs: [],
  ids: [],
  activeId: undefined,
  activeSong: undefined,
  setActiveSong: (song?: Song) => set({ activeSong: song }),

  isLoading: false,
  setIsLoading: (isLoading: boolean) => set({ isLoading }),

  isPlaying: false,
  setIsPlaying: (isPlaying: boolean) => set({ isPlaying }),

  preloadedSongId: undefined,
  setPreloadedSongId: (preloadedSongId?: string) => set({ preloadedSongId }),

  playbackCommand: undefined,
  playbackCommandId: 0,
  handledPlaybackCommandId: 0,
  seek: undefined,
  seekId: 0,
  repeatMode: readRepeatMode(),
  setRepeatMode: (repeatMode: RepeatMode) => {
    set({ repeatMode })
    if (typeof window === "undefined") return

    try {
      window.localStorage.setItem(repeatPreferenceKey, repeatMode)
    } catch {
      // The repeat button still works for the current page if storage is blocked.
    }
  },

  savedPosition: 0,
  setSavedPosition: (savedPosition: number) => set({ savedPosition }),

  sourcePlaylistId: undefined,
  startPlayback: (id: string, songs?: Song[], playlistId?: string, autoplay = true) => {
    const progressState = usePlayerProgress.getState()
    if (progressState.progress !== 0) progressState.setProgress(0)

    set(state => {
      const queue = songs ?? state.songs
      return {
        songs: queue,
        ids: songs ? queue.map(song => String(song.id)) : state.ids,
        activeId: id,
        activeSong: queue.find(song => String(song.id) === id),
        isLoading: autoplay,
        isPlaying: false,
        savedPosition: 0,
        seek: undefined,
        playbackCommand: autoplay ? "play" : "pause",
        playbackCommandId: state.playbackCommandId + 1,
        sourcePlaylistId: songs ? playlistId : state.sourcePlaylistId,
      }
    })
  },
  markPlaybackPaused: () => set({ isPlaying: false, isLoading: false, playbackCommand: "pause" }),
  togglePlayback: () =>
    set(state => ({
      playbackCommand: state.isPlaying ? "pause" : "play",
      playbackCommandId: state.playbackCommandId + 1,
    })),
  stopPlayback: () =>
    set(state => ({
      playbackCommand: "pause",
      playbackCommandId: state.playbackCommandId + 1,
      seek: 0,
      seekId: state.seekId + 1,
    })),
  requestPlaybackCommand: (playbackCommand: "play" | "pause") =>
    set(state => ({
      playbackCommand,
      playbackCommandId: state.playbackCommandId + 1,
    })),
  claimPlaybackCommand: id => {
    const state = get()
    if (state.playbackCommandId !== id || state.handledPlaybackCommandId === id) return false
    set({ handledPlaybackCommandId: id })
    return true
  },
  requestSeek: (seek: number) =>
    set(state => ({
      seek,
      seekId: state.seekId + 1,
    })),
  removeSong: id => {
    const songId = String(id)
    const player = usePlayer.getState()
    const isActive = String(player.activeId ?? "") === songId
    const progress = usePlayerProgress.getState()
    if (isActive && progress.progress !== 0) progress.setProgress(0)

    set(state => ({
      songs: state.songs.filter(song => String(song.id) !== songId),
      ids: state.ids.filter(queuedId => String(queuedId) !== songId),
      preloadedSongId: state.preloadedSongId === songId ? undefined : state.preloadedSongId,
      ...(isActive ? { activeId: undefined, activeSong: undefined, isLoading: false, isPlaying: false, savedPosition: 0, seek: undefined, playbackCommand: undefined } : {}),
    }))
  },
  reset: () => {
    const progressState = usePlayerProgress.getState()
    if (progressState.progress !== 0) progressState.setProgress(0)

    set({
      songs: [],
      ids: [],
      activeId: undefined,
      activeSong: undefined,
      isLoading: false,
      isPlaying: false,
      preloadedSongId: undefined,
      playbackCommand: undefined,
      playbackCommandId: 0,
      handledPlaybackCommandId: 0,
      seek: undefined,
      seekId: 0,
      savedPosition: 0,
      sourcePlaylistId: undefined,
    })
  },
}))

export default usePlayer
