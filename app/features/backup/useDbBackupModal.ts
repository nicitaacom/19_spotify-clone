import { create } from "zustand"

interface DbBackupModalStore {
  isOpen: boolean
  legacy: boolean
  setLegacy: (legacy: boolean) => void

  transferActive: boolean
  setTransferActive: (transferActive: boolean) => void

  songExportOpen: boolean
  setSongExportOpen: (songExportOpen: boolean) => void

  onOpen: () => void
  onClose: () => void
}

const useDbBackupModal = create<DbBackupModalStore>(set => ({
  isOpen: false,
  legacy: false,
  setLegacy: legacy => set({ legacy }),

  transferActive: false,
  setTransferActive: transferActive => set({ transferActive }),

  songExportOpen: false,
  setSongExportOpen: songExportOpen => set({ songExportOpen }),

  onOpen: () => set({ isOpen: true, legacy: false }),
  onClose: () => set({ isOpen: false, legacy: false }),
}))

export default useDbBackupModal
