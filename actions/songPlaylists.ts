"use server"

import { getUserSongPlaylists } from "@/actions/playlists"

export async function getSongPlaylists(songId: string) {
  const bySong = await getUserSongPlaylists([songId])
  return bySong[String(songId)] ?? []
}

// Similar metadata can indicate duplicate uploads, but does not prove the audio is identical.
export async function getSimilarSongPlaylists(songId: string) {
  const { createServerComponentClient } = await import("@/libs/supabaseServer")
  const supabase = await createServerComponentClient()
  const id = Number(songId)
  if (!Number.isSafeInteger(id)) return []
  const { data: song, error } = await supabase.from("19_songs").select("title, author").eq("id", id).maybeSingle()
  if (error || !song) throw new Error("Could not load song details.")
  // Escape LIKE wildcards so a title containing %, _ or a backslash is matched literally.
  const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&")
  const { data: matches, error: matchError } = await supabase.from("19_songs").select("id")
    .ilike("title", escapeLike(song.title)).ilike("author", escapeLike(song.author)).neq("id", id).limit(100)
  if (matchError) throw new Error("Could not load similar songs.")
  const ids = (matches ?? []).map(row => String(row.id))
  const playlists = await getUserSongPlaylists(ids)
  return ids.map(id => ({ id, playlists: playlists[id] ?? [] }))
}
