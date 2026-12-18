import { NextResponse } from "next/server"
import { commerceAdmin as admin } from "@/libs/commerceAdmin"
import { requireCommerceUser, commerceError, isId } from "@/libs/commerceHttp"
import { normalizeYoutubePlaylist, parsePlaylistPrice } from "@/libs/commerceRules"
import { isOwnerId } from "@/libs/getOwnerIds"
import { getPlaylistSlug } from "@/libs/helpers"

export async function POST(request: Request) {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user

  try {
    const body = await request.json()
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Expected playlist details.")
    if (body.id != null && !isId(body.id)) throw new Error("Invalid playlist.")

    if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 200)
      throw new Error("Enter a title of up to 200 characters.")

    if (!["public", "unlisted", "private"].includes(body.visibility)) throw new Error("Invalid visibility.")

    if (body.description != null && (typeof body.description !== "string" || body.description.length > 5000))
      throw new Error("Description must be at most 5,000 characters.")

    const songs = body.songs ?? []
    const removed = body.removed_songs ?? []

    if (!Array.isArray(removed) || removed.length > 2000 || removed.some(id => !/^\d+$/.test(String(id))))
      throw new Error("Invalid removed tracks.")

    if (
      !Array.isArray(songs) ||
      songs.length > 2000 ||
      songs.some(s => !s || !/^\d+$/.test(String(s.id)) || typeof s.is_paid !== "boolean")
    )
      throw new Error("Invalid track settings.")

    const hasPaidSongs = songs.some(song => song.is_paid)
    const price = parsePlaylistPrice(body.price_cents)
    const youtube = normalizeYoutubePlaylist(body.youtube_url)
    const title = body.title.trim()
    const description = body.description?.trim() || null

    if (!body.id) {
      if (songs.length || removed.length) throw new Error("Add songs after creating the playlist.")
      const baseSlug = getPlaylistSlug(title)

      for (let attempt = 0; attempt < 10; attempt++) {
        const slug = attempt ? `${baseSlug}-${attempt + 1}` : baseSlug
        const { data, error } = await admin.rpc("create_library_playlist", {
          p_user_id: user.id, p_slug: slug, p_title: title, p_description: description,
          p_visibility: body.visibility, p_price_cents: price, p_youtube_url: youtube,
        })
        if (!error) return NextResponse.json({ id: data, slug })
        if (error.code !== "23505") throw error
        if (error.message.includes("title")) throw new Error("You already have a playlist with this name.")
      }

      throw new Error("Choose another playlist name.")
    }

    const playlistId: string = body.id
    const { data: playlist, error: playlistError } = await admin.from("19_playlists").select("user_id,slug").eq("id", playlistId).maybeSingle()
    if (playlistError) throw playlistError
    if (!playlist || !isOwnerId(playlist.user_id)) return NextResponse.json({ error: "Playlist not found." }, { status: 404 })

    const { data: orders, error: ordersError } = await admin.from("19_playlist_orders").select("id").eq("playlist_id", playlistId).in("status", ["pending", "paid", "suspended"]).limit(1)
    if (ordersError) throw ordersError
    if (orders?.length && body.visibility === "private") throw new Error("Purchased playlists must remain accessible. Use unlisted visibility.")
    const { data: members, error: membersError } = await admin.from("19_playlist_songs").select("song_id").eq("playlist_id", playlistId)
    if (membersError) throw membersError
    const memberIds = new Set((members ?? []).map(member => String(member.song_id)))
    if (songs.some(song => !memberIds.has(String(song.id)))) throw new Error("A song is no longer in this playlist. Refresh before saving.")

    const { error: configError } = await admin.from("19_playlist_commerce").upsert({
      playlist_id: playlistId,
      price_cents: price,
      youtube_url: youtube,
      sales_enabled: hasPaidSongs && body.visibility !== "private",
    })
    if (configError) throw configError
    const { error: detailsError } = await admin.from("19_playlists").update({ title, description, visibility: body.visibility, updated_at: new Date().toISOString() }).eq("id", playlistId)
    if (detailsError) throw detailsError

    if (songs.length) {
      const { data: currentAccess, error: currentAccessError } = await admin.from("19_song_access").select("song_id,requires_login").eq("playlist_id", playlistId)
      if (currentAccessError) throw currentAccessError
      const loginBySong = new Map((currentAccess ?? []).map(row => [String(row.song_id), row.requires_login]))
      const { error: accessError } = await admin.from("19_song_access").upsert(songs.map(song => ({ playlist_id: playlistId, song_id: Number(song.id), is_paid: song.is_paid, requires_login: loginBySong.get(String(song.id)) ?? false })), { onConflict: "playlist_id,song_id" })
      if (accessError) throw accessError
      const { error: positionError } = await admin.from("19_playlist_songs").upsert(songs.map((song, position) => ({ playlist_id: playlistId, song_id: Number(song.id), position })), { onConflict: "playlist_id,song_id" })
      if (positionError) throw positionError
    }

    if (removed.length) {
      const { error: removeError } = await admin.from("19_playlist_songs").delete().eq("playlist_id", playlistId).in("song_id", removed.map(Number))
      if (removeError) throw removeError
    }

    return NextResponse.json({ id: playlistId, slug: playlist.slug })
  } catch (error) {
    return commerceError(error)
  }
}
