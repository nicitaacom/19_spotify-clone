import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import Player from "@/components/Player"
import usePlayer from "@/hooks/usePlayer"
import type { Song } from "@/types"

const engine = vi.hoisted(() => ({
  sounds: new Map<string, unknown>(),
  listeners: new Map<string, { onplay: (id: number) => void; onpause: () => void; onloaderror: (id: number, error: unknown) => void }>(),
}))

vi.mock("use-sound", () => ({
  default: (url: string, listeners: { onplay: (id: number) => void; onpause: () => void; onloaderror: (id: number, error: unknown) => void }) => {
    engine.listeners.set(url, listeners)
    return [() => {}, { sound: engine.sounds.get(url) }]
  },
}))

vi.mock("@/hooks/usePlayOnPhone", () => ({ default: () => ({ postNowPlaying() {}, volumeForHowl: (volume: number) => volume }) }))
vi.mock("@/hooks/usePreloadNextTrack", () => ({ default: () => {} }))
vi.mock("@/components/MediaItem", () => ({ default: () => null }))
vi.mock("@/components/LikeButton", () => ({ default: () => null }))
vi.mock("@/components/AddToPlaylistButton", () => ({ default: () => null }))
vi.mock("@/components/Slider", () => ({ default: () => null }))
vi.mock("@/components/PlayerProgressBar", () => ({ default: () => null }))

vi.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ user: { id: "u1" }, isLoading: false }) }))
vi.mock("@/hooks/useGetSongById", () => ({ default: () => ({ song: undefined }) }))
vi.mock("@/app/providers/PlaybackSyncProvider", () => ({ useExclusivePlaybackSource: () => {} }))

const song = { id: "1", title: "Test song", author: "Artist", user_id: "owner", song_path: "song.mp3", image_path: "" } as Song

// `retry` gets a new identity on every call, the way a real hook's useCallback result can when one of its own
// deps briefly changes - this is what used to cancel a queued pause before it executed.
vi.mock("@/hooks/useSongPlayUrl", () => ({
  default: () => ({ url: "song.mp3", error: undefined, unlockSlug: undefined, expiresAt: undefined, retry: () => {} }),
}))

function createSound(url: string) {
  let playing = false

  const sound = {
    play: vi.fn(),
    playing: () => playing,
    pause: vi.fn(() => { playing = false }),
    seek: () => 20,
    once: vi.fn(),
    off: vi.fn(),
    unload: vi.fn(),
    onplay: () => {
      playing = true
      engine.listeners.get(url)?.onplay(1)
    },
    onpause: () => {
      playing = false
      engine.listeners.get(url)?.onpause()
    },
  }

  engine.sounds.set(url, sound)
  return sound
}

afterEach(() => {
  cleanup()
  usePlayer.getState().reset()
  engine.sounds.clear()
  engine.listeners.clear()
})

test("Space pause still executes when an unrelated re-render happens first", async () => {
  const sound = createSound("song.mp3")
  usePlayer.getState().startPlayback(song.id, [song])
  render(<Player />)

  act(sound.onplay)
  expect(usePlayer.getState().isPlaying).toBe(true)

  const pauseButton = screen.getByRole("button", { name: "Pause" })
  pauseButton.focus()

  await act(async () => {
    fireEvent.keyDown(pauseButton, { code: "Space", key: " " })
    await new Promise(resolve => setTimeout(resolve, 0))
  })

  expect(usePlayer.getState().playbackCommand).toBe("pause")
  expect(sound.pause).toHaveBeenCalledOnce()
  expect(usePlayer.getState().isPlaying).toBe(false)
  expect(screen.getByRole("button", { name: "Play" })).toBeTruthy()
})

test("Space play from paused still executes when an unrelated re-render happens first", async () => {
  const sound = createSound("song.mp3")
  usePlayer.getState().startPlayback(song.id, [song], undefined, false)
  render(<Player />)

  expect(usePlayer.getState().isPlaying).toBe(false)

  const playButton = screen.getByRole("button", { name: "Play" })
  playButton.focus()

  await act(async () => {
    fireEvent.keyDown(playButton, { code: "Space", key: " " })
    await new Promise(resolve => setTimeout(resolve, 0))
  })

  expect(usePlayer.getState().playbackCommand).toBe("play")
  expect(sound.play).toHaveBeenCalledOnce()
})
