"use client"

import { useState, useRef, useCallback, useEffect } from "react"
import { useStore } from "zustand"
import { createStore } from "zustand/vanilla"
import { toast } from "react-hot-toast"

import { extractId3Metadata, Id3Metadata } from "../../slow-and-reverb/lib/id3AlbumArt"
import { encodeMp3 } from "../../slow-and-reverb/lib/encodeMp3"
import { bitrateChoices, closestStepIndex } from "../lib/bitrate"
import { describeError, namedError } from "../lib/describeError"
import { exportAction, exportKey, type SourceIdentity } from "../lib/exportKey"
import { id3AudioStart, MAX_PCM_BYTES, pcmBytes, readMp3Info } from "../lib/mp3Info"
import { PREVIEW_CHUNK_SEC } from "../lib/previewSchedule"
import { transcodeMp3 } from "../lib/transcodeMp3"

export interface CompressFileEngine {
  loadFile(file: File): Promise<void>
  clear(): void
  fileName: string | null
  buffer: AudioBuffer | null
  duration: number
  sourceBytes: number
  sourceBps: number
  choices: number[]
  kbpsIndex: number
  setKbpsIndex(index: number): void
  isPlaying: boolean
  getPosition(): number
  togglePlay(): void
  pause(): void
  seek(seconds: number): void
  isRendering: boolean
  encodePercent: number | null
  encodedReady: boolean
  compress(): Promise<void>
  download(): void
  encodePreview(startSec: number, seconds?: number): Promise<Awaited<ReturnType<typeof encodeMp3>> | null>
  albumArtUrl: string | null
  previewUrl: string | null
  getKickLevel(): number
}

async function codecBitrate(bytes: Uint8Array, mimeType: string): Promise<number | null> {
  try {
    const { parseBuffer } = await import("music-metadata")
    const metadata = await parseBuffer(bytes, mimeType || undefined, { skipCovers: true })
    const bitrate = metadata.format.bitrate
    if (bitrate && Number.isFinite(bitrate) && bitrate > 0) return bitrate
  } catch (error) {
    console.error("parseBuffer failed", error)
  }
  return null
}

function sliceAudioBuffer(buffer: AudioBuffer, startSec: number, seconds: number): AudioBuffer {
  const rate = buffer.sampleRate
  const start = Math.min(Math.max(0, buffer.length - 1), Math.max(0, Math.floor(startSec * rate)))
  const length = Math.min(buffer.length - start, Math.max(1, Math.floor(seconds * rate)))
  const channels = Math.min(2, buffer.numberOfChannels)
  const out = new AudioBuffer({ length, numberOfChannels: channels, sampleRate: rate })
  for (let channel = 0; channel < channels; channel++) {
    out.getChannelData(channel).set(buffer.getChannelData(channel).subarray(start, start + length))
  }
  return out
}

function saveMp3File(mp3: Awaited<ReturnType<typeof encodeMp3>>, base: string, kbps: number): void {
  const name = `${base} (${kbps}kbps).mp3`
  const url = URL.createObjectURL(mp3)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.appendChild(link)
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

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

function createCompressFileState() {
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

export function useCompressFileEngine(): CompressFileEngine {
  const [store] = useState(createCompressFileState)
  const { fileName, setFileName, buffer, setBuffer, duration, setDuration, sourceBytes, setSourceBytes, sourceBps, setSourceBps, choices, setChoices, kbpsIndex, setKbpsIndexState, isPlaying, setIsPlaying, isRendering, setIsRendering, encodePercent, setEncodePercent, onProgress, encodedReady, setEncodedReady, albumArtUrl, setAlbumArtUrl, previewUrl, setPreviewUrl } = useStore(store)

  const ctxRef = useRef<AudioContext | null>(null)
  const sourceRef = useRef<AudioBufferSourceNode | null>(null)
  const generationRef = useRef(0)
  const openGenerationRef = useRef(0)
  const pausedOffsetSecRef = useRef(0)
  const startCtxTimeRef = useRef(0)
  const startOffsetSecRef = useRef(0)
  const isPlayingRef = useRef(false)
  const isRenderingRef = useRef(false)
  const bufferRef = useRef<AudioBuffer | null>(null)
  const albumArtUrlRef = useRef<string | null>(null)
  const metadataRef = useRef<Id3Metadata | null>(null)
  const choicesRef = useRef<number[]>([])
  const kbpsIndexRef = useRef(0)
  const fileNameRef = useRef<string | null>(null)
  const previewUrlRef = useRef<string | null>(null)
  const sourceFileRef = useRef<File | null>(null)
  const identityRef = useRef<SourceIdentity | null>(null)
  const encodedMp3Ref = useRef<{ key: string; mp3: Awaited<ReturnType<typeof encodeMp3>> } | null>(null)

  useEffect(() => { bufferRef.current = buffer }, [buffer])
  useEffect(() => { isPlayingRef.current = isPlaying }, [isPlaying])

  const getPosition = useCallback((): number => {
    const ctx = ctxRef.current
    const buf = bufferRef.current
    if (!ctx || !buf) return pausedOffsetSecRef.current
    if (!isPlayingRef.current) return pausedOffsetSecRef.current
    const elapsed = ctx.currentTime - startCtxTimeRef.current
    const pos = startOffsetSecRef.current + elapsed
    return Math.max(0, Math.min(pos, buf.duration))
  }, [])

  const getKickLevel = useCallback(() => 0, [])

  const stopCurrent = useCallback(() => {
    const src = sourceRef.current
    if (!src) return
    src.onended = null
    try { src.stop() } catch { /* already stopped */ }
    try { src.disconnect() } catch { /* already disconnected */ }
    sourceRef.current = null
  }, [])

  const playFromOffset = useCallback((offsetSec: number) => {
    const ctx = ctxRef.current
    const buf = bufferRef.current
    if (!ctx || !buf) return

    stopCurrent()

    const source = ctx.createBufferSource()
    source.buffer = buf
    source.connect(ctx.destination)
    sourceRef.current = source

    const clampedOffset = Math.max(0, Math.min(offsetSec, buf.duration))
    startCtxTimeRef.current = ctx.currentTime
    startOffsetSecRef.current = clampedOffset
    const generation = ++generationRef.current

    source.onended = () => {
      if (generationRef.current !== generation) return
      isPlayingRef.current = false
      setIsPlaying(false)
      pausedOffsetSecRef.current = 0
      sourceRef.current = null
    }

    try {
      source.start(0, clampedOffset)
      isPlayingRef.current = true
      setIsPlaying(true)
    } catch (error) {
      console.error(`Could not start playback of "${fileNameRef.current ?? "the open file"}"`, error)
      toast.error(`Could not start playback of "${fileNameRef.current ?? "the open file"}". ${describeError(error)}`)
    }
  }, [stopCurrent])

  const loadFile = useCallback(async (file: File) => {
    if (file.type && !file.type.startsWith("audio/")) {
      toast.error(`"${file.name}" is ${file.type}, not an audio file.`)
      return
    }

    const generation = ++openGenerationRef.current
    let nextArtUrl: string | null = null

    try {
      if (ctxRef.current) {
        stopCurrent()
        try { await ctxRef.current.close() } catch { /* already closed */ }
        ctxRef.current = null
      }

      let head = new Uint8Array(await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer())
      if (openGenerationRef.current !== generation) return
      const tagEnd = id3AudioStart(head)
      if (tagEnd > head.length && tagEnd < file.size) {
        head = new Uint8Array(await file.slice(0, Math.min(file.size, tagEnd + 65536)).arrayBuffer())
        if (openGenerationRef.current !== generation) return
      }
      const info = readMp3Info(head, file.size)
      const id3 = extractId3Metadata(head.buffer.slice(0))
      if (id3.artData) {
        const artFile = new Blob([id3.artData], { type: id3.artMime })
        nextArtUrl = URL.createObjectURL(artFile)
      }

      const AudioCtx =
        (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
        AudioContext
      const ctx = new AudioCtx()
      ctxRef.current = ctx

      const tooBig = info != null && pcmBytes(info.durationSec, info.sampleRate, info.channels) > MAX_PCM_BYTES
      let decoded: AudioBuffer | null = null
      let measuredBps = info?.bitrateBps ?? 0
      let durationSec = info?.durationSec ?? 0
      let sampleRate = info?.sampleRate ?? 44100
      if (!tooBig) {
        const arrayBuffer = await file.arrayBuffer()
        if (openGenerationRef.current !== generation) {
          if (nextArtUrl) URL.revokeObjectURL(nextArtUrl)
          return
        }
        const preserved = arrayBuffer.slice(0)
        try {
          decoded = await ctx.decodeAudioData(arrayBuffer)
        } catch (error) {
          if (!info || !(error instanceof DOMException) || error.name !== "EncodingError") {
            throw namedError(
              error instanceof Error ? error.name : "EncodingError",
              `decodeAudioData rejected "${file.name}" (${file.type || "no MIME type"}, ${file.size} bytes).`,
              error,
            )
          }
        }
        if (decoded) {
          const codecBps = await codecBitrate(new Uint8Array(preserved), file.type)
          measuredBps = codecBps ?? (decoded.duration > 0 ? (file.size * 8) / decoded.duration : measuredBps)
          durationSec = decoded.duration
          sampleRate = decoded.sampleRate
        }
      }
      if (openGenerationRef.current !== generation) {
        if (nextArtUrl) URL.revokeObjectURL(nextArtUrl)
        try { await ctx.close() } catch { /* already closed */ }
        if (ctxRef.current === ctx) ctxRef.current = null
        return
      }
      if (!decoded && !info) {
        throw namedError(
          "EncodingError",
          `decodeAudioData returned no audio and readMp3Info found no MPEG frame in "${file.name}" (${file.type || "no MIME type"}, ${file.size} bytes).`,
        )
      }

      const nextChoices = bitrateChoices({
        sourceBps: measuredBps,
        durationSec,
        sourceBytes: file.size,
        sampleRate,
      })
      const preview = decoded ? null : URL.createObjectURL(file)

      if (albumArtUrlRef.current) URL.revokeObjectURL(albumArtUrlRef.current)
      albumArtUrlRef.current = nextArtUrl
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = preview
      metadataRef.current = id3
      sourceFileRef.current = preview ? file : null
      nextArtUrl = null

      stopCurrent()
      pausedOffsetSecRef.current = 0
      startOffsetSecRef.current = 0
      startCtxTimeRef.current = 0
      generationRef.current = 0
      isPlayingRef.current = false
      bufferRef.current = decoded
      choicesRef.current = nextChoices
      kbpsIndexRef.current = closestStepIndex(nextChoices)
      fileNameRef.current = file.name
      identityRef.current = { name: file.name, size: file.size, lastModified: file.lastModified }
      encodedMp3Ref.current = null
      setEncodedReady(false)

      setIsPlaying(false)
      setBuffer(decoded)
      setDuration(durationSec)
      setFileName(file.name)
      setAlbumArtUrl(albumArtUrlRef.current)
      setPreviewUrl(preview)
      setSourceBytes(file.size)
      setSourceBps(measuredBps)
      setChoices(nextChoices)
      setKbpsIndexState(kbpsIndexRef.current)
    } catch (error) {
      if (nextArtUrl) URL.revokeObjectURL(nextArtUrl)
      if (openGenerationRef.current !== generation) return
      console.error(`Could not open "${file.name}"`, error)
      toast.error(`Could not open "${file.name}" (${file.type || "no MIME type"}, ${file.size} bytes). ${describeError(error)}`)
    }
  }, [stopCurrent])

  const pause = useCallback(() => {
    if (!isPlayingRef.current) return
    pausedOffsetSecRef.current = getPosition()
    stopCurrent()
    isPlayingRef.current = false
    setIsPlaying(false)
  }, [getPosition, stopCurrent])

  const togglePlay = useCallback(() => {
    const ctx = ctxRef.current
    const buf = bufferRef.current
    if (!ctx || !buf) return
    if (isPlayingRef.current) {
      pause()
      return
    }
    ctx.resume().catch(() => {})
    generationRef.current += 1
    playFromOffset(pausedOffsetSecRef.current)
  }, [pause, playFromOffset])

  const seek = useCallback((seconds: number) => {
    const buf = bufferRef.current
    if (!buf) return
    const clamped = Math.max(0, Math.min(seconds, buf.duration))
    pausedOffsetSecRef.current = clamped
    if (isPlayingRef.current) {
      ctxRef.current?.resume().catch(() => {})
      playFromOffset(clamped)
    }
  }, [playFromOffset])

  const setKbpsIndex = useCallback((index: number) => {
    const count = choicesRef.current.length
    if (count === 0) return
    const next = Math.max(0, Math.min(count - 1, Math.round(index)))
    kbpsIndexRef.current = next
    setKbpsIndexState(next)
    const identity = identityRef.current
    const kbps = choicesRef.current[next]
    const key = identity != null && kbps != null ? exportKey(identity, kbps) : null
    setEncodedReady(key !== null && encodedMp3Ref.current?.key === key)
  }, [])

  const clear = useCallback(() => {
    openGenerationRef.current += 1
    stopCurrent()
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {})
      ctxRef.current = null
    }
    if (albumArtUrlRef.current) {
      URL.revokeObjectURL(albumArtUrlRef.current)
      albumArtUrlRef.current = null
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
    }
    metadataRef.current = null
    sourceFileRef.current = null
    bufferRef.current = null
    choicesRef.current = []
    kbpsIndexRef.current = 0
    fileNameRef.current = null
    identityRef.current = null
    encodedMp3Ref.current = null
    pausedOffsetSecRef.current = 0
    isPlayingRef.current = false
    setBuffer(null)
    setFileName(null)
    setDuration(0)
    setAlbumArtUrl(null)
    setPreviewUrl(null)
    setSourceBytes(0)
    setSourceBps(0)
    setChoices([])
    setKbpsIndexState(0)
    setIsPlaying(false)
    setEncodedReady(false)
  }, [stopCurrent])

  const encodePreview = useCallback(async (startSec: number, seconds = PREVIEW_CHUNK_SEC) => {
    const chosen = choicesRef.current[kbpsIndexRef.current]
    if (chosen == null) return null
    const windowSeconds = Math.max(0.05, seconds)
    const buf = bufferRef.current
    if (buf) return encodeMp3(sliceAudioBuffer(buf, startSec, windowSeconds), undefined, undefined, chosen)
    const sourceFile = sourceFileRef.current
    if (!sourceFile) return null
    return transcodeMp3(sourceFile, chosen, null, undefined, { startSec, seconds: windowSeconds })
  }, [])

  const compress = useCallback(async (): Promise<void> => {
    if (isRenderingRef.current) return
    const buf = bufferRef.current
    const sourceFile = sourceFileRef.current
    const chosen = choicesRef.current[kbpsIndexRef.current]
    const identity = identityRef.current
    if ((!buf && !sourceFile) || chosen == null || identity == null) return

    const base = identity.name.replace(/\.[^/.]+$/, "")
    const key = exportKey(identity, chosen)
    if (exportAction(encodedMp3Ref.current?.key ?? null, key) === "ready") {
      setEncodedReady(true)
      return
    }

    const generation = openGenerationRef.current
    isRenderingRef.current = true
    setIsRendering(true)
    setEncodePercent(0)
    try {
      const mp3 = buf
        ? await encodeMp3(buf, onProgress, metadataRef.current ?? undefined, chosen)
        : await transcodeMp3(sourceFile as File, chosen, metadataRef.current, onProgress)

      if (openGenerationRef.current !== generation) return
      // Kept here for the "Download" button - never saved on its own. An auto-download opens a save dialog, and one
      // Esc or one closed file-manager window on autopilot lost the file, so the whole compress started again.
      encodedMp3Ref.current = { key, mp3 }
      const currentKbps = choicesRef.current[kbpsIndexRef.current]
      const identityNow = identityRef.current
      const currentKey = identityNow != null && currentKbps != null ? exportKey(identityNow, currentKbps) : null
      setEncodedReady(currentKey !== null && currentKey === key)
    } catch (error) {
      console.error(`Could not encode "${base}.mp3" at ${chosen} kbps`, error)
      toast.error(`Could not encode "${base}.mp3" at ${chosen} kbps. ${describeError(error)}`, { id: "compress-export" })
    } finally {
      isRenderingRef.current = false
      setIsRendering(false)
      setEncodePercent(null)
    }
  }, [])

  const download = useCallback((): void => {
    const chosen = choicesRef.current[kbpsIndexRef.current]
    const identity = identityRef.current
    const kept = encodedMp3Ref.current
    if (chosen == null || identity == null || kept == null) return
    if (kept.key !== exportKey(identity, chosen)) return
    const base = identity.name.replace(/\.[^/.]+$/, "")
    saveMp3File(kept.mp3, base, chosen)
  }, [])

  useEffect(() => {
    return () => {
      stopCurrent()
      if (ctxRef.current) ctxRef.current.close().catch(() => {})
      if (albumArtUrlRef.current) URL.revokeObjectURL(albumArtUrlRef.current)
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    }
  }, [stopCurrent])

  return {
    loadFile,
    clear,
    fileName,
    buffer,
    duration,
    sourceBytes,
    sourceBps,
    choices,
    kbpsIndex,
    setKbpsIndex,
    isPlaying,
    getPosition,
    togglePlay,
    pause,
    seek,
    isRendering,
    encodePercent,
    encodedReady,
    compress,
    download,
    encodePreview,
    albumArtUrl,
    previewUrl,
    getKickLevel,
  }
}
