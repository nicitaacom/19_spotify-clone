import { create } from "zustand"

import { Song, SongEditPlaylist } from "@/types"

interface EditSongModalStore {
  isOpen: boolean
  song: Song | null
  playlistId: string | null
  currentPlaylist: SongEditPlaylist | null
  onUpdate: ((updated: Song) => void) | null
  onOpen: (song: Song, onUpdate: (updated: Song) => void, playlistId?: string, currentPlaylist?: SongEditPlaylist | null) => void
  onClose: () => void
}

const useEditSongModal = create<EditSongModalStore>(set => ({
  isOpen: false,
  song: null,
  playlistId: null,
  currentPlaylist: null,
  onUpdate: null,
  onOpen: (song, onUpdate, playlistId, currentPlaylist) => set({ isOpen: true, song, onUpdate, playlistId: playlistId ?? null, currentPlaylist: currentPlaylist ?? null }),
  onClose: () => set({ isOpen: false, song: null, playlistId: null, currentPlaylist: null, onUpdate: null }),
}))

export default useEditSongModal
