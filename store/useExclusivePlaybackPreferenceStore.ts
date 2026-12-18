"use client"

import { create, type StateCreator } from "zustand"
import { persist } from "zustand/middleware"

export const EXCLUSIVE_PLAYBACK_STORAGE_KEY = "exclusive-playback-preference"

interface ExclusivePlaybackPreferenceStore {
  enabledByUserId: Record<string, boolean>
  hasHydrated: boolean
  setHasHydrated: (hasHydrated: boolean) => void

  setEnabled: (userId: string, enabled: boolean) => void
}

const exclusivePlaybackPreferenceStore: StateCreator<ExclusivePlaybackPreferenceStore> = set => ({
  enabledByUserId: {},
  hasHydrated: false,
  setHasHydrated: hasHydrated => set({ hasHydrated }),

  setEnabled: (userId, enabled) =>
    set(state => ({
      enabledByUserId: {
        ...state.enabledByUserId,
        [userId]: enabled,
      },
    })),
})

const useExclusivePlaybackPreferenceStore = create<ExclusivePlaybackPreferenceStore>()(
  persist(
    exclusivePlaybackPreferenceStore,
    {
      name: EXCLUSIVE_PLAYBACK_STORAGE_KEY,
      partialize: state => ({ enabledByUserId: state.enabledByUserId }),
      onRehydrateStorage: () => state => state?.setHasHydrated(true),
    },
  ),
)

export default useExclusivePlaybackPreferenceStore
