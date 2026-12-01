import { NextResponse } from "next/server"
import { commerceAdmin } from "@/libs/commerceAdmin"
import { getOwnerIds } from "@/libs/getOwnerIds"
import { getPlaylistSlug } from "@/libs/helpers"
import { getSongAccess, getViewer } from "@/libs/playlistAccess"
import { libraryUnavailableResponse, privateNoStore } from "@/libs/commerceHttp"
import { signBackupDownloads } from "../backupData"

async function purchasedSongIds(userId: string | null, songIds: number[]) {
  if (!userId || !songIds.length) return new Set<number>()

  const { data, error } = await commerceAdmin
    .from("19_songs")
    .select("id,memberships:19_playlist_songs!inner(playlist:19_playlists!inner(purchases:19_playlist_orders!inner()))")
    .in("id", songIds)
    .eq("memberships.playlist.purchases.user_id", userId)
    .eq("memberships.playlist.purchases.status", "paid")
    .limit(1, { referencedTable: "memberships" })
  if (error) throw error
  return new Set((data ?? []).map(song => song.id))
}

export async function GET(request: Request) {
  const cursor = new URL(request.url).searchParams.get("after") ?? "0"
  const after = Number(cursor)
  if (!/^\d+$/.test(cursor) || !Number.isSafeInteger(after)) {
    return NextResponse.json({ error: "Invalid song export cursor." }, { status: 400, headers: privateNoStore })
  }

  try {
    const viewer = await getViewer()
    const { data: songs, error } = await commerceAdmin.rpc("list_playable_song_files", {
      p_user_id: viewer.id,
      p_admin_ids: getOwnerIds(),
      p_after: after,
    })
    if (error) throw error
    const page = songs ?? []
    const accessById = await getSongAccess(page.map(song => String(song.id)), viewer)
    const signedIn = viewer.id !== null
    const playable = page.filter(song => {
      const access = accessById.get(String(song.id))
      return access?.can_play === true && (signedIn || access.login_restricted === false)
    })
    const paidSongIds = playable.flatMap(song => accessById.get(String(song.id))?.is_paid === true ? [song.id] : [])
    const purchased = await purchasedSongIds(viewer.id, paidSongIds)
    const exportable = playable.filter(song => {
      const access = accessById.get(String(song.id))
      return access?.is_paid === false || purchased.has(song.id)
    })
    const urls = await signBackupDownloads("songs", exportable.map(song => song.song_path), 15 * 60)
    const files = exportable.flatMap(song => {
      const url = urls.get(song.song_path)
      if (!url) return []
      const extension = song.song_path.toLowerCase().endsWith(".m4a") ? "m4a" : "mp3"
      const name = `${song.id}-${getPlaylistSlug(song.title ?? "song").slice(0, 100)}.${extension}`
      return [{ name, url }]
    })
    // Keep paging even when all playable songs on this page are excluded from export.
    return NextResponse.json({ files, skipped: exportable.length - files.length, nextAfter: page.at(-1)?.id ?? null }, { headers: privateNoStore })
  } catch (error) {
    const unavailable = libraryUnavailableResponse(error)
    if (unavailable) return unavailable
    console.error("Could not prepare playable songs for export", error)
    return NextResponse.json({ error: "Could not prepare the song export. Try again." }, { status: 503, headers: privateNoStore })
  }
}
