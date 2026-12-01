import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import PlayerContent from "@/components/PlayerContent"
import usePlayer from "@/hooks/usePlayer"
import type { Song } from "@/types"

const engine = vi.hoisted(() => ({
  sounds: new Map<string, unknown>(),
  listeners: new Map<string, { onplay: (id: number) => void; onpause: () => void }>(),
}))
vi.mock("use-sound", () => ({
  default: (url: string, listeners: { onplay: (id: number) => void; onpause: () => void }) => {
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
