import supabaseClient from "@/libs/supabaseClient"

export async function addSongToPlaylist(playlistId: string, songId: string) {
  const { data, error } = await supabaseClient
    .from("19_playlist_songs")
    .select("position")
    .eq("playlist_id", playlistId)
    .order("position", { ascending: false })
    .limit(1)
  if (error) throw error

  const { error: insertError } = await supabaseClient.from("19_playlist_songs").insert({
    playlist_id: playlistId,
    song_id: Number(songId),
    position: (data?.[0]?.position ?? -1) + 1,
  })
  if (insertError) throw insertError

  const { error: touchError } = await supabaseClient
    .from("19_playlists")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", playlistId)
  if (touchError) throw touchError
}
