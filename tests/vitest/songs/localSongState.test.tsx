import { act, cleanup, renderHook } from "@testing-library/react"
import { useState } from "react"
import { afterEach, expect, test } from "vitest"
import { useStore, type StoreApi } from "zustand"
import { createMySongsStore } from "@/app/(site)/my-songs/store/useMySongs"
import { createDuplicateSongState } from "@/store/useDuplicateSong"

afterEach(cleanup)

function mountSongStore<T>(create: () => StoreApi<T>) {
  return renderHook(() => {
    const [store] = useState(create)
    return useStore(store)
  })
}

test("song list filters stay independent for each mounted list", () => {
  const first = mountSongStore(() => createMySongsStore([]))
  const second = mountSongStore(() => createMySongsStore([]))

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
  const first = mountSongStore(() => createDuplicateSongState("First copy"))
  const second = mountSongStore(() => createDuplicateSongState("Second copy"))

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
