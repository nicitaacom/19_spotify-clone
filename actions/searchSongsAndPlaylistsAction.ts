"use server"

import { createServerComponentClient } from "@/libs/supabaseServer"
import { Playlist, PlaylistOption, Song } from "@/types"
import { withSongAccess } from "@/libs/playlistAccess"
import { getUserSongPlaylists } from "@/actions/playlists"
import { normalizeSongSearchQuery, searchSongRows } from "@/actions/searchSongRows"
import { withSongEditContexts } from "@/actions/songEditContexts"
import { isOwnerId } from "@/libs/getOwnerIds"
import { musicTextPattern } from "@/libs/musicTextMatch"

type SongPlaylistRef = Pick<PlaylistOption, "id" | "slug" | "title">

const searchSongsAndPlaylistsAction = async (
  query: string,
): Promise<{ songs: Song[]; playlists: Playlist[]; songPlaylists: Record<string, SongPlaylistRef[]> } | string> => {
  const normalizedQuery = normalizeSongSearchQuery(query)
  if (!normalizedQuery) return { songs: [], playlists: [], songPlaylists: {} }

  const supabase = await createServerComponentClient()
  const [songs, { data: playlists, error: playlistsError }] = await Promise.all([
    searchSongRows(supabase, normalizedQuery),
    supabase.from("19_playlists").select("*").filter("title", "imatch", musicTextPattern(normalizedQuery)).order("created_at", { ascending: false }),
  ])

  if (typeof songs === "string") return songs

  if (playlistsError) {
    console.log("searchSongsAndPlaylistsAction playlists error - ", playlistsError.message)
    if (!songs.length) return `Playlist search failed. ${playlistsError.message}`
  }

  const [songsWithAccess, songPlaylists] = await Promise.all([
    withSongAccess(songs),
    getUserSongPlaylists(songs.map(song => String(song.id))),
  ])

  const { data: { user } } = await supabase.auth.getUser()
  const songsForEditor = isOwnerId(user?.id) ? await withSongEditContexts(songsWithAccess) : songsWithAccess
  return {
    songs: songsForEditor,
    playlists: (playlists as Playlist[]) ?? [],
    songPlaylists,
  }
}

export default searchSongsAndPlaylistsAction
