import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import PlayerContent from "@/components/PlayerContent"
import usePlayer from "@/hooks/usePlayer"
import type { Song } from "@/types"

type SoundListeners = {
  onplay: (id: number) => void
  onpause: () => void
  onend: () => void
  onloaderror: (id: number, error: unknown) => void
}

const engine = vi.hoisted(() => ({
  sounds: new Map<string, unknown>(),
  listeners: new Map<string, SoundListeners>(),
}))

vi.mock("use-sound", () => ({
  default: (url: string, listeners: SoundListeners) => {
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

const song = { id: "1", title: "Test song", author: "Artist", user_id: "owner", song_path: "song.mp3", image_path: "" } as Song

function createSound(url: string) {
  let playing = false
  let positionSec = 20

  const sound = {
    play: vi.fn(),
    playing: () => playing,
    pause: vi.fn(() => { playing = false }),
    duration: () => 180,
    // the same as Howler: seek() and seek(id) read the position, seek(position, id) sets it
    seek: vi.fn((...args: number[]) => {
      if (args.length === 2) positionSec = args[0]
      return positionSec
    }),
    onend: () => {
      positionSec = 179.95
      engine.listeners.get(url)?.onend()
    },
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

function renderPlayer(url: string) {
  return <PlayerContent key={url} song={song} songUrl={url} onRefreshUrl={() => {}} />
}

afterEach(() => {
  cleanup()
  usePlayer.getState().reset()
  engine.sounds.clear()
  engine.listeners.clear()
})

const pauseSources = test.each(["player button", "native audio pause"])

pauseSources("%s keeps the track paused after a remount until Play is pressed", async source => {
  const first = createSound("original.mp3")
  const next = createSound("refreshed.mp3")
  usePlayer.getState().startPlayback(song.id, [song])
  const view = render(renderPlayer("original.mp3"))
  expect(first.play).toHaveBeenCalledOnce()
  act(first.onplay)

  if (source === "player button") {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Pause" })) })
    expect(first.pause).toHaveBeenCalledOnce()
  } else {
    act(first.onpause)
  }

  expect(usePlayer.getState().playbackCommand).toBe("pause")

  await act(async () => { view.rerender(renderPlayer("refreshed.mp3")) })
  expect(next.play).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Play" }))
  expect(next.play).toHaveBeenCalledOnce()
})

test("a pause supersedes playback that is still loading", async () => {
  const sound = createSound("loading.mp3")
  usePlayer.getState().startPlayback(song.id, [song])
  render(renderPlayer("loading.mp3"))
  expect(sound.play).toHaveBeenCalledOnce()

  await act(async () => { usePlayer.getState().requestPlaybackCommand("pause") })
  act(sound.onplay)
  expect(sound.pause).toHaveBeenCalledTimes(2)
  expect(usePlayer.getState().isPlaying).toBe(false)
  expect(usePlayer.getState().playbackCommand).toBe("pause")
})

test("a remount leaves a previously playing track paused until Play is pressed", () => {
  const first = createSound("original.mp3")
  const next = createSound("refreshed.mp3")
  usePlayer.getState().startPlayback(song.id, [song])
  const view = render(renderPlayer("original.mp3"))
  act(first.onplay)

  view.rerender(renderPlayer("refreshed.mp3"))
  expect(first.unload).toHaveBeenCalledOnce()
  expect(next.play).not.toHaveBeenCalled()
  expect(usePlayer.getState().playbackCommand).toBe("pause")

  fireEvent.click(screen.getByRole("button", { name: "Play" }))
  expect(next.play).toHaveBeenCalledOnce()
  expect(next.once).toHaveBeenCalledWith("play", expect.any(Function))
})

test("leaving and restoring the page pauses the track even if the player stays mounted", () => {
  const sound = createSound("original.mp3")
  usePlayer.getState().startPlayback(song.id, [song])
  render(renderPlayer("original.mp3"))
  act(sound.onplay)

  act(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))
  })

  expect(sound.pause).toHaveBeenCalledOnce()
  expect(sound.play).toHaveBeenCalledOnce()
  expect(usePlayer.getState().playbackCommand).toBe("pause")
  expect(screen.getByRole("button", { name: "Play" })).toBeTruthy()
})

test("Play refreshes audio that failed while paused and resumes the same track", async () => {
  const failed = createSound("failed.mp3")
  const replacement = createSound("replacement.mp3")
  const refresh = vi.fn()
  usePlayer.getState().startPlayback(song.id, [song], undefined, false)
  const view = render(<PlayerContent key="failed" song={song} songUrl="failed.mp3" onRefreshUrl={refresh} />)

  act(() => { engine.listeners.get("failed.mp3")?.onloaderror(1, 4) })
  expect(refresh).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Play" }))
  expect(refresh).toHaveBeenCalledOnce()
  expect(failed.play).not.toHaveBeenCalled()

  await act(async () => {
    view.rerender(<PlayerContent key="replacement" song={song} songUrl="replacement.mp3" onRefreshUrl={refresh} />)
  })
  expect(replacement.play).toHaveBeenCalledOnce()
  act(replacement.onplay)
  expect(usePlayer.getState().isPlaying).toBe(true)
})

test("pause and resume use the same audio instance", async () => {
  const sound = createSound("playing.mp3")
  usePlayer.getState().startPlayback(song.id, [song])
  render(renderPlayer("playing.mp3"))
  act(sound.onplay)

  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Pause" })) })
  act(sound.onpause)
  fireEvent.click(screen.getByRole("button", { name: "Play" }))
  expect(sound.play).toHaveBeenCalledTimes(2)
  expect(sound.seek).not.toHaveBeenCalledWith(0, 1)
  act(sound.onplay)
  expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy()
})

test("Play after the song ended starts it from 0", async () => {
  const sound = createSound("ended.mp3")
  usePlayer.getState().startPlayback(song.id, [song])
  render(renderPlayer("ended.mp3"))
  act(sound.onplay)

  await act(async () => { sound.onend() })
  expect(usePlayer.getState().isPlaying).toBe(false)

  fireEvent.click(screen.getByRole("button", { name: "Play" }))
  expect(sound.seek).toHaveBeenCalledWith(0, 1)
  expect(sound.play).toHaveBeenCalledTimes(2)
  act(sound.onplay)
  expect(usePlayer.getState().isPlaying).toBe(true)
})

test("a new url after the song ended leaves no end position to come back to", async () => {
  const ended = createSound("ended.mp3")
  createSound("refreshed.mp3")
  usePlayer.getState().startPlayback(song.id, [song])
  const view = render(renderPlayer("ended.mp3"))
  act(ended.onplay)

  await act(async () => { ended.onend() })
  await act(async () => { view.rerender(renderPlayer("refreshed.mp3")) })
  expect(usePlayer.getState().savedPosition).toBe(0)
})
