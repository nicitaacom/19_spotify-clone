import { namedError } from "@/libs/errorText"

import type { Mp3Frames } from "./mp3Frames"

export interface FilePlayer {
  element: HTMLAudioElement
  duration(): number
  position(): number
  play(): Promise<void>
  seek(seconds: number): Promise<void>
  setSpeed(speed: number): void
  release(): void
}

/**
 * Plays a file straight from disk through one <audio> element, so a long song starts at once.
 * An MP3 is sought by giving the element the file from the wanted frame on, because the element's
 * own seek lands off on a changing bit rate (mp3Frames.ts).
 */
export async function openFilePlayer(file: File, frames: Mp3Frames | null): Promise<FilePlayer> {
  const element = new Audio()
  // speed moves the pitch with it, as on a slowed record (Safari before 17 reads its own name)
  Object.assign(element, { preservesPitch: false, webkitPreservesPitch: false })
  let url = ""
  let startSec = 0 // where in the song the element's current source begins

  const setSource = (fromByte: number) => {
    const previous = url
    url = URL.createObjectURL(fromByte ? file.slice(fromByte, file.size, file.type) : file)
    element.src = url
    if (previous) URL.revokeObjectURL(previous)
  }

  // a piece of an MP3 guesses its own length wrong, so the frame list gives the length
  const duration = () => frames?.duration ?? element.duration

  const play = async () => {
    try {
      await element.play()
    } catch (error) {
      // a seek while playing changes the source, which cancels the earlier play() on purpose
      if ((error as Error).name !== "AbortError") throw error
    }
  }

  const release = () => {
    element.onplay = element.onpause = element.onended = element.ondurationchange = element.onerror = null
    element.pause()
    element.removeAttribute("src")
    element.load()
    URL.revokeObjectURL(url)
  }

  setSource(0)

  try {
    await new Promise<void>((resolve, reject) => {
      element.onloadedmetadata = () => resolve()
      element.onerror = () => reject(namedError("MediaError", `code ${element.error?.code}: ${element.error?.message || "the browser gave no message"}`))
    })
  } catch (error) {
    release()
    throw error
  }

  element.onloadedmetadata = null
  element.onerror = null

  return {
    element,
    duration,
    play,
    release,
    position: () => Math.min(startSec + element.currentTime, duration()),
    setSpeed: speed => {
      // the default rate is the one a new source starts with
      element.defaultPlaybackRate = speed
      element.playbackRate = speed
    },
    seek: async seconds => {
      const at = Math.max(0, Math.min(seconds, duration()))

      if (!frames) {
        element.currentTime = at
        return
      }

      const frame = Math.min(frames.offsets.length - 1, Math.floor(at / frames.frameSec))
      const wasPlaying = !element.paused
      startSec = frame * frames.frameSec
      setSource(frame ? frames.offsets[frame] : 0)
      if (wasPlaying) await play()
    },
  }
}
