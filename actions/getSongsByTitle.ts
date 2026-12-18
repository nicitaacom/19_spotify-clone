import { createServerComponentClient } from "@/libs/supabaseServer"
import { Song } from "@/types"
import { withSongAccess } from "@/libs/playlistAccess"
import { normalizeSongSearchQuery, searchSongRows } from "@/actions/searchSongRows"
import { withSongEditContexts } from "@/actions/songEditContexts"
import { getIsOwner } from "@/libs/getIsOwner"

import getSongs from "./getSongs"

const getSongsByTitle = async (title: string): Promise<Song[]> => {
  if (!title) return getSongs()

  const supabase = await createServerComponentClient()
  const songs = await searchSongRows(supabase, normalizeSongSearchQuery(title))

  if (typeof songs === "string") {
    console.log("getSongsByTitle error - ", songs)
    return []
  }

  const accessible = await withSongAccess(songs)
  return await getIsOwner() ? withSongEditContexts(accessible) : accessible
}

export default getSongsByTitle
