import { create } from "zustand"

import { PlaylistOption, Song } from "@/types"

interface AddToPlaylistModalStore {
  isOpen: boolean
  song: Song | null
  onAdded: ((playlist: PlaylistOption) => void) | null
  onOpen: (song: Song, onAdded?: (playlist: PlaylistOption) => void) => void
  onClose: () => void
}

const useAddToPlaylistModal = create<AddToPlaylistModalStore>(set => ({
  isOpen: false,
  song: null,
  onAdded: null,
  onOpen: (song, onAdded) => set({ isOpen: true, song, onAdded: onAdded ?? null }),
  onClose: () => set({ isOpen: false, song: null, onAdded: null }),
}))

export default useAddToPlaylistModal
