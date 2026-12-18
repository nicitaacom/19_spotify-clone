import { create } from "zustand"

interface CreatePlaylistModalStore {
  isOpen: boolean
  skipRedirect: boolean
  initialTitle: string
  createdPlaylistId: string | null
  setCreatedPlaylistId: (createdPlaylistId: string | null) => void

  onOpen: (options?: { skipRedirect?: boolean; initialTitle?: string }) => void
  onClose: () => void
}

const useCreatePlaylistModal = create<CreatePlaylistModalStore>(set => ({
  isOpen: false,
  skipRedirect: false,
  initialTitle: "",
  createdPlaylistId: null,
  setCreatedPlaylistId: (createdPlaylistId) => set({ createdPlaylistId }),

  onOpen: (options) => set({
    isOpen: true,
    skipRedirect: options?.skipRedirect ?? false,
    initialTitle: options?.initialTitle ?? "",
    createdPlaylistId: null,
  }),
  onClose: () => set({ isOpen: false, skipRedirect: false }),
}))

export default useCreatePlaylistModal
