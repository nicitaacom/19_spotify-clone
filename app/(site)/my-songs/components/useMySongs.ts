"use client"

import { useState } from "react"
import { useStore } from "zustand"
import { createStore } from "zustand/vanilla"
import type { Song } from "@/types"

type UploadRange = "all" | "7" | "30" | "365"
type DateOrder = "newest" | "oldest"

interface MySongsState {
  sourceSongs: Song[]
  setSourceSongs: (sourceSongs: Song[]) => void

  songs: Song[]
  setSongs: (update: Song[] | ((songs: Song[]) => Song[])) => void

  search: string
  setSearch: (search: string) => void

  uploadRange: UploadRange
  setUploadRange: (uploadRange: UploadRange) => void

  uploadCutoff: number | null
  setUploadCutoff: (uploadCutoff: number | null) => void

  dateOrder: DateOrder
  setDateOrder: (dateOrder: DateOrder) => void

  selectedPlaylistIds: string[]
  setSelectedPlaylistIds: (selectedPlaylistIds: string[]) => void

  togglePlaylist: (playlistId: string) => void

  includeUnassigned: boolean
  setIncludeUnassigned: (includeUnassigned: boolean) => void

  playlistMenuOpen: boolean
  setPlaylistMenuOpen: (playlistMenuOpen: boolean | ((current: boolean) => boolean)) => void
}

function createMySongsStore(initialSongs: Song[]) {
  return createStore<MySongsState>()(set => ({
    sourceSongs: initialSongs,
    setSourceSongs: sourceSongs => set({ sourceSongs }),

    songs: initialSongs,
    setSongs: update => set(state => ({ songs: typeof update === "function" ? update(state.songs) : update })),

    search: "",
    setSearch: search => set({ search }),

    uploadRange: "all",
    setUploadRange: uploadRange => set({ uploadRange }),

    uploadCutoff: null,
    setUploadCutoff: uploadCutoff => set({ uploadCutoff }),

    dateOrder: "newest",
    setDateOrder: dateOrder => set({ dateOrder }),

    selectedPlaylistIds: [],
    setSelectedPlaylistIds: selectedPlaylistIds => set({ selectedPlaylistIds }),

    togglePlaylist: playlistId => set(state => ({
      selectedPlaylistIds: state.selectedPlaylistIds.includes(playlistId)
        ? state.selectedPlaylistIds.filter(id => id !== playlistId)
        : [...state.selectedPlaylistIds, playlistId],
    })),

    includeUnassigned: false,
    setIncludeUnassigned: includeUnassigned => set({ includeUnassigned }),

    playlistMenuOpen: false,
    setPlaylistMenuOpen: playlistMenuOpen => set(state => ({
      playlistMenuOpen: typeof playlistMenuOpen === "function" ? playlistMenuOpen(state.playlistMenuOpen) : playlistMenuOpen,
    })),
  }))
}

export default function useMySongs(initialSongs: Song[]) {
  const [store] = useState(() => createMySongsStore(initialSongs))
  return useStore(store)
}
