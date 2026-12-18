import "server-only"

import { musicTextPattern } from "@/libs/musicTextMatch"
import { songTagSearchValues } from "@/libs/songTags"
import type { createServerComponentClient } from "@/libs/supabaseServer"
import type { Song } from "@/types"

type SearchClient = Awaited<ReturnType<typeof createServerComponentClient>>

const SONG_SEARCH_LIMIT = 100
const SEARCH_WORD = new RegExp("[\\p{L}\\p{M}\\p{N}]+", "gu")
export const normalizeSongSearchQuery = (query: string) => query.trim().normalize("NFC").slice(0, 200)

function findSongsByText(supabase: SearchClient, column: "title" | "author", terms: string[]) {
  const request = supabase.from("19_songs").select("*")
  for (const term of terms) request.filter(column, "imatch", musicTextPattern(term))
  return request.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(SONG_SEARCH_LIMIT)
}

export async function searchSongRows(supabase: SearchClient, query: string): Promise<Song[] | string> {
  if (!query) return []

  const { data, error } = await supabase.rpc("search_music_songs", { p_query: query })
  const phraseMatches = (data as Song[] | null) ?? []
  const words = Array.from(new Set(query.match(SEARCH_WORD) ?? []))
  const terms = words.length ? words : [query]
  const searchByTerms = terms.length > 1 || terms[0] !== query || /[её]/i.test(query)
  if (phraseMatches.length >= SONG_SEARCH_LIMIT || (phraseMatches.length > 0 && !searchByTerms)) return phraseMatches

  if (error) console.log("searchSongRows RPC error - ", error.message)

  // Each term must match the same field. Terms can overlap, as in "every day" and "EVERYDAY".
  const tagValues = error ? songTagSearchValues(query) : []
  const [titleResult, authorResult, tagResult] = await Promise.all([
    findSongsByText(supabase, "title", terms),
    findSongsByText(supabase, "author", terms),
    tagValues.length
      ? supabase.from("19_songs").select("*").overlaps("tags", tagValues)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(SONG_SEARCH_LIMIT)
      : { data: [], error: null },
  ])

  const textError = titleResult.error ?? authorResult.error
  if (textError) console.log("searchSongRows text search error - ", textError.message)
  if (tagResult.error) console.log("searchSongRows tag search error - ", tagResult.error.message)

  const textAndTagMatches = ([
    ...(titleResult.data ?? []),
    ...(authorResult.data ?? []),
    ...(tagResult.data ?? []),
  ] as Song[]).sort((first, second) => (second.created_at ?? "").localeCompare(first.created_at ?? ""))

  if (textError && !phraseMatches.length && !textAndTagMatches.length) {
    return `Song search failed. ${textError.message}`
  }

  const matches = new Map(phraseMatches.map(song => [String(song.id), song]))

  for (const song of textAndTagMatches) {
    const id = String(song.id)
    if (!matches.has(id)) matches.set(id, song)
    if (matches.size >= SONG_SEARCH_LIMIT) break
  }

  return Array.from(matches.values())
}
