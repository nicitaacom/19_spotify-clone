import { createServerComponentClient } from "@/libs/supabaseServer"
import { cache } from "react"
import { Song } from "@/types"
import { withSongEditContexts } from "@/actions/songEditContexts"
import { isOwnerId } from "@/libs/getOwnerIds"

const getSongsByUserId = cache(async (): Promise<Song[]> => {
  const supabase = await createServerComponentClient()

  const { data: { user }, error: sessionError } = await supabase.auth.getUser()
  const userId = user?.is_anonymous ? null : user?.id

  if (sessionError && sessionError.message !== "Auth session missing!") {
    console.log(14, "session error in getSongsByUserId - ", sessionError.message)
  }

  if (sessionError || !userId) return []

  const { data, error } = await supabase
    .from("19_songs")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })

  if (error) {
    console.log(25, "select songs eq user_id error in getSongsByUserId - ", error.message)
  }

  const songs = (data as Song[]) || []
  return isOwnerId(userId) ? withSongEditContexts(songs) : songs
})

export default getSongsByUserId
