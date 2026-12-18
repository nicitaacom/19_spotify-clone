import { beforeEach, expect, test, vi } from "vitest"
import { getPlaylistSongsByPlaylistIds } from "@/actions/playlists"

const fixture = vi.hoisted(() => ({ access: vi.fn(), getImages: vi.fn() }))

vi.mock("@/libs/supabaseServer", () => ({
  createServerComponentClient: async () => ({ from: () => ({ select: () => ({ in: () => ({ order: async () => ({ data: [
    {
      playlist_id: "playlist",
      song_id: 1,
      position: 0
    }, {
      playlist_id: "playlist",
      song_id: 2,
      position: 1
    },
  ] }) }) }) }) }),
}))

vi.mock("@/libs/commerceAdmin", () => ({ commerceAdmin: { from: () => ({ select: () => ({ in: fixture.getImages }) }) } }))

vi.mock("@/libs/playlistAccess", async () => {
  const { isLibrarySchemaMissing } = await import("@/libs/librarySchema")
  return { isCommerceSchemaMissing: isLibrarySchemaMissing, getSongAccess: fixture.access, getViewer: async () => ({ id: null, isOwner: false }) }
})

beforeEach(() => vi.resetAllMocks())

test("playlist cover fallbacks use playback access for each song", async () => {
  fixture.access.mockResolvedValue(new Map([["1", { can_play: false }], ["2", { can_play: true }]]))
  fixture.getImages.mockResolvedValue({ data: [{ id: 2, image_path: "public.png" }] })

  const playlists = await getPlaylistSongsByPlaylistIds(["playlist"])
  expect(fixture.getImages).toHaveBeenCalledExactlyOnceWith("id", [2])
  expect(playlists.get("playlist")?.map(item => item.song)).toEqual([null, { id: "2", image_path: "public.png" }])
})

test("missing database functions preserve playlist membership while withholding song artwork", async () => {
  fixture.access.mockRejectedValue({ code: "PGRST202", message: "Could not find public.resolve_song_access" })
  const playlists = await getPlaylistSongsByPlaylistIds(["playlist"])
  expect(playlists.get("playlist")?.map(item => [item.song_id, item.song])).toEqual([["1", null], ["2", null]])
  expect(fixture.getImages).not.toHaveBeenCalled()
})
