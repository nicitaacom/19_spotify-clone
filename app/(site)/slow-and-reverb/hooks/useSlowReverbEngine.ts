"use client"

import { useState, useRef, useCallback, useEffect } from "react"
import { toast } from "react-hot-toast"
import { errorText } from "@/libs/errorText"
import { closeEditorAudioContext } from "@/libs/releaseEditorAudio"

import { id3AudioStart } from "../../compress-file/lib/mp3Info"
import { buildEffectsGraph, EffectsParams, semitonesToRatio } from "../lib/buildEffectsGraph"
import { renderOffline } from "../lib/renderOffline"
import { encodeMp3 } from "../lib/encodeMp3"
import { extractId3Metadata, Id3Metadata } from "../lib/id3AlbumArt"
import { createKickDetector, KickDetector } from "../lib/kickDetector"
import { FilePlayer, openFilePlayer } from "../lib/filePlayer"
import { indexMp3Frames } from "../lib/mp3Frames"

interface PresetValues {
  speed: number
  reverb: number
  bass: number
  pitchSt: number
}

export interface SlowReverbEngine {
  loadFile(file: File): Promise<void>
  fileName: string | null
  buffer: AudioBuffer | null // the unpacked song, for the wave and Download
  isUnpacking: boolean // the song already plays, `buffer` is still on its way
  duration: number
  isPlaying: boolean
  getPosition(): number
  togglePlay(): void
  pause(): void
  seek(seconds: number): void
  speed: number
  setSpeed(v: number): void
  reverb: number
  setReverb(v: number): void
  bass: number
  setBass(v: number): void
  pitchSemitones: number
  setPitchSemitones(v: number): void
  pitchEnabled: boolean
  setPitchEnabled(v: boolean): void
  applyPreset(values: PresetValues): void
  isRendering: boolean
  download(): Promise<void>
  clear(): void
  albumArtUrl: string | null
  getKickLevel(): number
}

const showPlayError = (error: unknown) => {
  console.error("Playback failed", error)
  toast.error(`Playback failed. ${errorText(error)}`)
}

export function useSlowReverbEngine(): SlowReverbEngine {
  const [fileName, setFileName] = useState<string | null>(null)
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null)
  const [isUnpacking, setIsUnpacking] = useState(false)
  const [duration, setDuration] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [speed, setSpeedState] = useState(1)
  const [reverb, setReverbState] = useState(0)
  const [bass, setBassState] = useState(0)
  const [pitchSemitones, setPitchSemitonesState] = useState(0)
  const [pitchEnabled, setPitchEnabledState] = useState(false)
  const [isRendering, setIsRendering] = useState(false)
  const [albumArtUrl, setAlbumArtUrl] = useState<string | null>(null)

  // Audio engine refs
  const ctxRef = useRef<AudioContext | null>(null)
  const playerRef = useRef<FilePlayer | null>(null)
  const lowshelfRef = useRef<BiquadFilterNode | null>(null)
  const wetGainRef = useRef<GainNode | null>(null)
  const pitchShifterRef = useRef<ReturnType<typeof import("../lib/pitchShifter").createPitchShifter> | null>(null)
  const kickAnalyserRef = useRef<AnalyserNode | null>(null)
  const kickTimeDataRef = useRef<Float32Array | null>(null)
  const kickDetectorRef = useRef<KickDetector | null>(null)

  // the latest drop wins: whatever an older one still has running is thrown away
  const openGenerationRef = useRef(0)

  const speedRef = useRef(1)
  const reverbRef = useRef(0)
  const bassRef = useRef(0)
  const pitchSemitonesRef = useRef(0)
  const pitchEnabledRef = useRef(false)
  const isPlayingRef = useRef(false)
  const bufferRef = useRef<AudioBuffer | null>(null)
  const albumArtUrlRef = useRef<string | null>(null)
  const metadataRef = useRef<Id3Metadata | null>(null)

  // Sync refs
  useEffect(() => { speedRef.current = speed }, [speed])
  useEffect(() => { reverbRef.current = reverb }, [reverb])
  useEffect(() => { bassRef.current = bass }, [bass])
  useEffect(() => { pitchSemitonesRef.current = pitchSemitones }, [pitchSemitones])
  useEffect(() => { pitchEnabledRef.current = pitchEnabled }, [pitchEnabled])
  useEffect(() => { bufferRef.current = buffer }, [buffer])
  useEffect(() => { isPlayingRef.current = isPlaying }, [isPlaying])

  // closing the context drops the whole effects graph with it
  const releaseSong = useCallback(() => {
    playerRef.current?.release()
    playerRef.current = null
    if (ctxRef.current) closeEditorAudioContext(ctxRef.current)
    ctxRef.current = null
    lowshelfRef.current = null
    wetGainRef.current = null
    pitchShifterRef.current = null
    kickAnalyserRef.current = null
    kickTimeDataRef.current = null
    kickDetectorRef.current = null
    isPlayingRef.current = false
  }, [])

  const getPosition = useCallback((): number => playerRef.current?.position() ?? 0, [])

  // Kick onset strength (0..1) for the reactive background. Time-domain RMS of a 120 Hz
  // lowpassed tap, compared to the track's OWN recent average (see lib/kickDetector.ts) —
  // song-independent by construction, and blind to hats/claps/vocals because the tap is
  // hard low-passed before we ever measure it. Returns 0 on non-onset frames.
  const getKickLevel = useCallback((): number => {
    const analyser = kickAnalyserRef.current
    const data = kickTimeDataRef.current
    const detector = kickDetectorRef.current
    if (!analyser || !data || !detector || !isPlayingRef.current) return 0
    analyser.getFloatTimeDomainData(data)
    let sumSq = 0
    for (let i = 0; i < data.length; i++) sumSq += data[i] * data[i]
    const rms = Math.sqrt(sumSq / data.length)
    return detector.update(rms, performance.now())
  }, [])

  // the song already plays; the wave and Download need it unpacked, which takes a while on a long one
  const unpack = useCallback(async (file: File, sampleRate: number, generation: number) => {
    try {
      const decoded = await new OfflineAudioContext(2, 1, sampleRate).decodeAudioData(await file.arrayBuffer())
      if (generation !== openGenerationRef.current) return
      bufferRef.current = decoded
      setBuffer(decoded)
    } catch (error) {
      if (generation !== openGenerationRef.current) return
      console.error("Decode failed", error)
      toast.error(`Could not decode "${file.name}", so the wave and Download are off. ${errorText(error)}`)
    } finally {
      if (generation === openGenerationRef.current) setIsUnpacking(false)
    }
  }, [])

  const loadFile = useCallback(async (file: File) => {
    if (!file.type.startsWith("audio/")) {
      toast.error(`"${file.name}" is ${file.type || "no MIME type"}, not an audio file.`)
      return
    }

    const generation = ++openGenerationRef.current

    try {
      // Only the ID3 tag (art + title/artist/album) and the frame headers are read here, so a long
      // song is ready at once. The tag is kept so download() can put it into the exported MP3.
      const tagEnd = id3AudioStart(new Uint8Array(await file.slice(0, 10).arrayBuffer()))
      const metadata = extractId3Metadata(await file.slice(0, tagEnd).arrayBuffer())
      const player = await openFilePlayer(file, await indexMp3Frames(file))
      if (generation !== openGenerationRef.current) return player.release()

      releaseSong()

      const AudioCtx =
        (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
        AudioContext

      const ctx = new AudioCtx()
      ctxRef.current = ctx

      const params: EffectsParams = {
        speed: speedRef.current,
        reverb: reverbRef.current,
        bass: bassRef.current,
        pitchSemitones: pitchSemitonesRef.current,
        pitchEnabled: pitchEnabledRef.current,
      }

      const graph = buildEffectsGraph(ctx, ctx.createMediaElementSource(player.element), params)
      lowshelfRef.current = graph.lowshelf
      wetGainRef.current = graph.wetGain
      pitchShifterRef.current = graph.pitchShifter
      kickAnalyserRef.current = graph.kickAnalyser
      // Reused time-domain buffer for RMS reads.
      kickTimeDataRef.current = new Float32Array(graph.kickAnalyser.fftSize)
      player.setSpeed(speedRef.current)
      playerRef.current = player

      player.element.onplay = () => {
        // a media key starts the element without togglePlay(), and a suspended context is silent
        ctx.resume().catch(() => {})
        // fresh history per play: a ~200 ms warm-up, during which kickDetector returns 0
        kickDetectorRef.current = createKickDetector()
        isPlayingRef.current = true
        setIsPlaying(true)
      }

      player.element.onpause = () => {
        // the end of the song gets here too: there the context stays on, so the reverb rings out
        if (!player.element.paused || player.element.ended) return
        ctx.suspend().catch(() => {})
        isPlayingRef.current = false
        setIsPlaying(false)
      }

      player.element.onended = () => {
        isPlayingRef.current = false
        setIsPlaying(false)
        player.seek(0).catch(showPlayError)
      }

      player.element.ondurationchange = () => setDuration(player.duration())
      player.element.onerror = () => showPlayError(`MediaError code ${player.element.error?.code}: ${player.element.error?.message}`)

      if (albumArtUrlRef.current) URL.revokeObjectURL(albumArtUrlRef.current)
      albumArtUrlRef.current = metadata.artData
        ? URL.createObjectURL(new Blob([metadata.artData], { type: metadata.artMime }))
        : null

      metadataRef.current = metadata
      bufferRef.current = null
      setBuffer(null)
      setIsUnpacking(true)
      setIsPlaying(false)
      setDuration(player.duration())
      setFileName(file.name)
      setAlbumArtUrl(albumArtUrlRef.current)
      unpack(file, ctx.sampleRate, generation)
    } catch (error) {
      if (generation !== openGenerationRef.current) return
      console.error("Open failed", error)
      toast.error(`Could not open "${file.name}". ${errorText(error)}`)
    }
  }, [releaseSong, unpack])

  const pause = useCallback(() => {
    playerRef.current?.element.pause()
  }, [])

  const togglePlay = useCallback(() => {
    const player = playerRef.current
    if (!player) return

    if (!player.element.paused) {
      player.element.pause()
      return
    }

    ctxRef.current?.resume().catch(() => {})
    player.play().catch(showPlayError)
  }, [])

  const seek = useCallback((seconds: number) => {
    // a jump starts a fresh kick history
    kickDetectorRef.current = createKickDetector()
    playerRef.current?.seek(seconds).catch(showPlayError)
  }, [])

  const setSpeed = useCallback((v: number) => {
    let clamped = Math.max(0.5, Math.min(1.5, v))
    clamped = Math.round(clamped * 20) / 20
    setSpeedState(clamped)
    speedRef.current = clamped
    // Transposition is independent of speed, so the shifter is untouched here.
    playerRef.current?.setSpeed(clamped)
  }, [])

  const setReverb = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(v)))
    setReverbState(clamped)
    reverbRef.current = clamped

    const ctx = ctxRef.current
    if (wetGainRef.current && ctx) wetGainRef.current.gain.setTargetAtTime(clamped / 100, ctx.currentTime, 0.03)
  }, [])

  const setBass = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(v)))
    setBassState(clamped)
    bassRef.current = clamped

    const ctx = ctxRef.current
    if (lowshelfRef.current && ctx) lowshelfRef.current.gain.setTargetAtTime((clamped / 100) * 12, ctx.currentTime, 0.03)
  }, [])

  const setPitchSemitones = useCallback((v: number) => {
    const clamped = Math.max(-12, Math.min(12, Math.round(v)))
    setPitchSemitonesState(clamped)
    pitchSemitonesRef.current = clamped

    const ctx = ctxRef.current

    if (pitchShifterRef.current && ctx && pitchEnabledRef.current) {
      pitchShifterRef.current.setRatio(semitonesToRatio(clamped), ctx.currentTime)
    }
  }, [])

  const setPitchEnabled = useCallback((enabled: boolean) => {
    setPitchEnabledState(enabled)
    pitchEnabledRef.current = enabled

    const ctx = ctxRef.current

    if (pitchShifterRef.current && ctx) {
      const ratio = enabled ? semitonesToRatio(pitchSemitonesRef.current) : 1
      pitchShifterRef.current.setRatio(ratio, ctx.currentTime)
    }
  }, [])

  const applyPreset = useCallback(
    (values: PresetValues) => {
      setSpeed(values.speed)
      setReverb(values.reverb)
      setBass(values.bass)

      if (values.pitchSt !== 0) {
        setPitchSemitones(values.pitchSt)
        setPitchEnabled(true)
      } else {
        setPitchSemitones(0)
        setPitchEnabled(false)
      }
    },
    [setSpeed, setReverb, setBass, setPitchSemitones, setPitchEnabled],
  )

  const clear = useCallback(() => {
    openGenerationRef.current += 1
    releaseSong()

    if (albumArtUrlRef.current) {
      URL.revokeObjectURL(albumArtUrlRef.current)
      albumArtUrlRef.current = null
    }

    metadataRef.current = null
    bufferRef.current = null
    setBuffer(null)
    setIsUnpacking(false)
    setFileName(null)
    setDuration(0)
    setAlbumArtUrl(null)
    setIsPlaying(false)
  }, [releaseSong])

  const download = async (): Promise<void> => {
    const buf = bufferRef.current
    if (isRendering || !buf) return

    setIsRendering(true)
    const base = (fileName || "track").replace(/\.[^/.]+$/, "")
    const speedVal = speedRef.current
    const rev = reverbRef.current
    const semitones = pitchSemitonesRef.current
    const enabled = pitchEnabledRef.current

    const pitchLabel =
      enabled && semitones !== 0 ? ` pitch ${semitones > 0 ? "+" : ""}${semitones}st` : ""
    const fileBase = `${base} (slowed ${speedVal}x, reverb ${rev}%${pitchLabel})`

    try {
      toast.loading("Rendering…", { id: "export" })

      const rendered = await renderOffline(buf, {
        speed: speedVal,
        reverb: rev,
        bass: bassRef.current,
        pitchSemitones: semitones,
        pitchEnabled: enabled,
      })

      const blob = await encodeMp3(rendered, (pct) => {
        toast.loading(`Encoding… ${pct}%`, { id: "export" })
      }, metadataRef.current ?? undefined)

      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${fileBase}.mp3`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      toast.success("Downloaded", { id: "export" })
    } catch (err) {
      console.error("Export failed", err)
      toast.error(`Export failed. ${errorText(err)}`, { id: "export" })
    } finally {
      setIsRendering(false)
    }
  }

  useEffect(() => {
    return () => {
      openGenerationRef.current += 1
      releaseSong()

      if (albumArtUrlRef.current) {
        URL.revokeObjectURL(albumArtUrlRef.current)
      }
    }
  }, [releaseSong])

  return {
    loadFile,
    fileName,
    buffer,
    isUnpacking,
    duration,
    isPlaying,
    getPosition,
    togglePlay,
    pause,
    seek,
    speed,
    setSpeed,
    reverb,
    setReverb,
    bass,
    setBass,
    pitchSemitones,
    setPitchSemitones,
    pitchEnabled,
    setPitchEnabled,
    applyPreset,
    isRendering,
    download,
    clear,
    albumArtUrl,
    getKickLevel,
  }
}
