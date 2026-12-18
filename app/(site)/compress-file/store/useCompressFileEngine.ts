import { createStore } from "zustand/vanilla"

type StateUpdater<T> = T | ((current: T) => T)

interface CompressFileState {
  fileName: string | null
  setFileName: (fileName: StateUpdater<string | null>) => void

  buffer: AudioBuffer | null
  setBuffer: (buffer: StateUpdater<AudioBuffer | null>) => void

  duration: number
  setDuration: (duration: StateUpdater<number>) => void

  sourceBytes: number
  setSourceBytes: (sourceBytes: StateUpdater<number>) => void

  sourceBps: number
  setSourceBps: (sourceBps: StateUpdater<number>) => void

  choices: number[]
  setChoices: (choices: StateUpdater<number[]>) => void

  kbpsIndex: number
  setKbpsIndexState: (kbpsIndex: StateUpdater<number>) => void

  isPlaying: boolean
  setIsPlaying: (isPlaying: StateUpdater<boolean>) => void

  isRendering: boolean
  setIsRendering: (isRendering: StateUpdater<boolean>) => void

  encodePercent: number | null
  setEncodePercent: (encodePercent: StateUpdater<number | null>) => void

  onProgress: (encodePercent: number) => void
  encodedReady: boolean
  setEncodedReady: (encodedReady: StateUpdater<boolean>) => void

  albumArtUrl: string | null
  setAlbumArtUrl: (albumArtUrl: StateUpdater<string | null>) => void

  previewUrl: string | null
  setPreviewUrl: (previewUrl: StateUpdater<string | null>) => void
}

export function createCompressFileState() {
  return createStore<CompressFileState>()(set => ({
    fileName: null,
    setFileName: value => set(state => ({ fileName: typeof value === "function" ? value(state.fileName) : value })),

    buffer: null,
    setBuffer: value => set(state => ({ buffer: typeof value === "function" ? value(state.buffer) : value })),

    duration: 0,
    setDuration: value => set(state => ({ duration: typeof value === "function" ? value(state.duration) : value })),

    sourceBytes: 0,
    setSourceBytes: value => set(state => ({ sourceBytes: typeof value === "function" ? value(state.sourceBytes) : value })),

    sourceBps: 0,
    setSourceBps: value => set(state => ({ sourceBps: typeof value === "function" ? value(state.sourceBps) : value })),

    choices: [],
    setChoices: value => set(state => ({ choices: typeof value === "function" ? value(state.choices) : value })),

    kbpsIndex: 0,
    setKbpsIndexState: value => set(state => ({ kbpsIndex: typeof value === "function" ? value(state.kbpsIndex) : value })),

    isPlaying: false,
    setIsPlaying: value => set(state => ({ isPlaying: typeof value === "function" ? value(state.isPlaying) : value })),

    isRendering: false,
    setIsRendering: value => set(state => ({ isRendering: typeof value === "function" ? value(state.isRendering) : value })),

    encodePercent: null,
    setEncodePercent: value => set(state => ({ encodePercent: typeof value === "function" ? value(state.encodePercent) : value })),

    onProgress: encodePercent => set({ encodePercent }),

    encodedReady: false,
    setEncodedReady: value => set(state => ({ encodedReady: typeof value === "function" ? value(state.encodedReady) : value })),

    albumArtUrl: null,
    setAlbumArtUrl: value => set(state => ({ albumArtUrl: typeof value === "function" ? value(state.albumArtUrl) : value })),

    previewUrl: null,
    setPreviewUrl: value => set(state => ({ previewUrl: typeof value === "function" ? value(state.previewUrl) : value })),
  }))
}
