import { create } from "zustand"
import { devtools, subscribeWithSelector } from "zustand/middleware"

// Its own store, apart from usePlayer: progress changes every 400ms, and inside usePlayer every component that reads
// the player (each song row, Sidebar, Header, PlayerContent) rendered again on each change. Only PlayerProgressBar
// reads it. Writers use getState() so they never subscribe.
interface PlayerProgressStore {
  progress: number
  setProgress: (progress: number) => void

  seekPreview: number | null
  setSeekPreview: (seekPreview: number | null) => void
}

type SetState = (fn: (prevState: PlayerProgressStore) => PlayerProgressStore) => void

const playerProgress = (set: SetState): PlayerProgressStore => ({
  progress: 0,
  setProgress: (progress: number) => set(state => ({ ...state, progress })),

  seekPreview: null,
  setSeekPreview: (seekPreview: number | null) => set(state => ({ ...state, seekPreview })),
})

const usePlayerProgress = create(subscribeWithSelector(devtools(playerProgress)))

export default usePlayerProgress
