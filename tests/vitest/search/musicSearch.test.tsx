import { createClient } from "@supabase/supabase-js"
import { beforeEach, expect, test, vi } from "vitest"

import getSongsByTitle from "@/actions/getSongsByTitle"
import searchSongsAndPlaylistsAction from "@/actions/searchSongsAndPlaylistsAction"
import type { Song } from "@/types"

const fixtures = vi.hoisted(() => ({
  createServerComponentClient: vi.fn(),
  withSongAccess: vi.fn(async (songs: Song[]) => songs),
  getUserSongPlaylists: vi.fn(async () => ({})),
}))

vi.mock("@/libs/supabaseServer", () => ({ createServerComponentClient: fixtures.createServerComponentClient }))
vi.mock("@/libs/playlistAccess", () => ({ withSongAccess: fixtures.withSongAccess }))
vi.mock("@/actions/playlists", () => ({ getUserSongPlaylists: fixtures.getUserSongPlaylists }))

function song(id: string, title: string, author = "", tags: string[] = []): Song {
  return { id, title, author, tags, user_id: "owner", song_path: "", image_path: "", created_at: `2026-11-${id}T00:00:00Z` }
}

const easy = song("17", "Easy Man (Royalty Free Music)", "Damma Beatz")
const everyday = song("23", "EVERYDAY ANYONE - vega - Басс и кик (ZERNOVKA)", "NOMINAL")
const exactPhrase = song("11", "Every Day on a Loop")
const splitAcrossFields = song("24", "Every Routine", "Daylight")
const tagged = song("25", "Morning", "", ["hip-hop"])

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

function mockCatalog(songs: Song[], phraseMatches: Song[] | null = []) {
  const fetch = vi.fn<typeof globalThis.fetch>(async input => {
    const url = new URL(String(input))

    if (url.pathname.endsWith("/rpc/search_music_songs")) {
      if (phraseMatches) return json(phraseMatches)
      return json({ code: "PGRST202", message: "Search function unavailable" }, 404)
    }

    if (url.pathname.endsWith("/19_playlists")) return json([])
    expect(url.pathname).toBe("/rest/v1/19_songs")
    const matches = songs.filter(item => {
      const textMatches = (["title", "author"] as const).every(column =>
        url.searchParams.getAll(column).every(filter => new RegExp(filter.slice("imatch.".length), "i").test(item[column]))
      )
      const tags = url.searchParams.get("tags")?.slice(4, -1).split(",")
      return textMatches && (!tags || tags.some(tag => item.tags?.includes(tag)))
    })
    return json(matches)
  })

  fixtures.createServerComponentClient.mockResolvedValue(createClient("https://music.example.test", "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch },
  }))
}

beforeEach(() => vi.clearAllMocks())

test("finds Easy Man even when the phrase lookup returns an empty list", async () => {
  mockCatalog([easy])

  expect(await searchSongsAndPlaylistsAction("easy")).toMatchObject({ songs: [easy] })
  expect(fixtures.withSongAccess).toHaveBeenCalledWith([easy])
  expect(fixtures.getUserSongPlaylists).toHaveBeenCalledWith([easy.id])
})

const testMatchingTerms = test.each(["every day", "everyday ev", "Басс-кик", "nom inal"])

testMatchingTerms("matches all typed terms for %s", async query => {
  mockCatalog([everyday, splitAcrossFields])

  expect(await searchSongsAndPlaylistsAction(query)).toMatchObject({ songs: [everyday] })
})

test("keeps phrase matches first and lists each matching song once", async () => {
  mockCatalog([everyday, exactPhrase], [exactPhrase])

  expect(await searchSongsAndPlaylistsAction("every day")).toMatchObject({ songs: [exactPhrase, everyday] })
})

test("uses the same matching on the search page", async () => {
  mockCatalog([everyday])

  expect(await getSongsByTitle("everyday ev")).toEqual([everyday])
})

test("includes both Cyrillic е and ё spellings even when exact spelling already matched", async () => {
  const plainE = song("26", "четвертый всадник *slowed & reverb*", "FACE")
  const dottedE = song("27", "ЧЕТВЁРТЫЙ ВСАДНИК", "FACE")
  mockCatalog([plainE, dottedE], [plainE])
  expect(await searchSongsAndPlaylistsAction("четве")).toMatchObject({ songs: [plainE, dottedE] })

  mockCatalog([plainE, dottedE], [dottedE])
  expect(await getSongsByTitle("четвё")).toEqual([dottedE, plainE])
})

test("keeps song tag aliases searchable when the database function is unavailable", async () => {
  mockCatalog([tagged, easy], null)

  expect(await searchSongsAndPlaylistsAction("hiphop")).toMatchObject({ songs: [tagged] })
})

test("returns an empty list when there is no match for all typed terms", async () => {
  mockCatalog([everyday, splitAcrossFields])

  expect(await searchSongsAndPlaylistsAction("everyday jazz")).toEqual({ songs: [], playlists: [], songPlaylists: {} })
})
