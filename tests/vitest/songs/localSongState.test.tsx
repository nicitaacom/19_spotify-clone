import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, expect, test } from "vitest"
import useMySongs from "@/app/(site)/my-songs/components/useMySongs"
import useDuplicateSong from "@/components/useDuplicateSong"

afterEach(cleanup)

test("song list filters stay independent for each mounted list", () => {
  const first = renderHook(() => useMySongs([]))
  const second = renderHook(() => useMySongs([]))

  act(() => {
    first.result.current.setSearch("ambient")
    first.result.current.togglePlaylist("playlist-1")
  })

  expect(first.result.current.search).toBe("ambient")
  expect(first.result.current.selectedPlaylistIds).toEqual(["playlist-1"])
  expect(second.result.current.search).toBe("")
  expect(second.result.current.selectedPlaylistIds).toEqual([])
})

test("duplicate song edits stay independent and cancellation clears the draft", () => {
  const first = renderHook(() => useDuplicateSong("First copy"))
  const second = renderHook(() => useDuplicateSong("Second copy"))

  act(() => {
    first.result.current.setTitle("Renamed")
    first.result.current.setTagDraft(["ambient"])
  })

  expect(second.result.current.title).toBe("Second copy")
  expect(second.result.current.tagDraft).toBeNull()

  act(() => first.result.current.cancelTagEdit())
  expect(first.result.current.tagDraft).toBeNull()
  expect(first.result.current.title).toBe("Renamed")
})
