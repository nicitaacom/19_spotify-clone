import { create } from "zustand"

type SongRequestSeed = { id: string; title: string; author: string; audio: File; cover: File }

interface UploadModalStore {
  isOpen: boolean
  songRequest: SongRequestSeed | null
  onOpen: () => void
  openSongRequest: (request: SongRequestSeed) => void
  clearSongRequest: () => void
  onClose: () => void
}

const useUploadModal = create<UploadModalStore>(set => ({
  isOpen: false,
  songRequest: null,
  onOpen: () => set({ isOpen: true, songRequest: null }),
  openSongRequest: songRequest => set({ isOpen: true, songRequest }),
  clearSongRequest: () => set({ songRequest: null }),
  onClose: () => set({ isOpen: false, songRequest: null }),
}))

export default useUploadModal
