import { createServerComponentClient } from "@/libs/supabaseServer"
import { Song } from "@/types"
import { withSongAccess } from "@/libs/playlistAccess"
import { withSongEditContexts } from "@/actions/songEditContexts"
import { getIsOwner } from "@/libs/getIsOwner"

import getSongs from "./getSongs"

const getSongsByTitle = async (title: string): Promise<Song[]> => {
  const supabase = await createServerComponentClient()

  if (!title) {
    const allSongs = await getSongs()
    return allSongs
  }

  const { data, error } = await supabase
    .rpc("search_music_songs", { p_query: title.trim().slice(0, 200) })

  if (error) {
    console.log(25, "error - ", error.message)
  }

  const accessible = await withSongAccess((data as Song[]) || [])
  return await getIsOwner() ? withSongEditContexts(accessible) : accessible
}

export default getSongsByTitle
