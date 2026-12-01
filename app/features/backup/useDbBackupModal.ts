import { create } from "zustand"

interface DbBackupModalStore {
  isOpen: boolean
  legacy: boolean
  onOpen: () => void
  onClose: () => void
  setLegacy: (legacy: boolean) => void
}

const useDbBackupModal = create<DbBackupModalStore>(set => ({
  isOpen: false,
  legacy: false,
  onOpen: () => set({ isOpen: true, legacy: false }),
  onClose: () => set({ isOpen: false, legacy: false }),
  setLegacy: legacy => set({ legacy }),
}))

export default useDbBackupModal
