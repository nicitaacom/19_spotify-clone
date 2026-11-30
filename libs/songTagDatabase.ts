import "server-only"

import { supabaseAdmin } from "@/libs/supabaseAdmin"
import { diagnoseSongTagDatabaseError } from "@/libs/songTags"

export function explainTagWriteError(error: unknown, tags: string[]) {
  return diagnoseSongTagDatabaseError(error, tags, async song_tags => {
    const result = await supabaseAdmin.rpc("valid_music_song_tags", { song_tags })
    return result.error ? null : result.data
  })
}
