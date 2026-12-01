import { NextResponse } from "next/server"
import { commerceAdmin } from "@/libs/commerceAdmin"
import { getOwnerIds } from "@/libs/getOwnerIds"
import { getPlaylistSlug } from "@/libs/helpers"
import { getSongAccess, getViewer } from "@/libs/playlistAccess"
import { libraryUnavailableResponse, privateNoStore } from "@/libs/commerceHttp"
import { signBackupDownloads } from "../backupData"

const PAGE_SIZE = 24
type ExportSong = { id: number; title: string | null; song_path: string | null }

async function eligibleSongs(songs: ExportSong[], viewer: { id: string | null }) {
  const accessById = await getSongAccess(songs.map(song => String(song.id)), viewer)
  const playable = songs.filter(song => {
    const access = accessById.get(String(song.id))
    return access?.can_play === true && (viewer.id !== null || access.login_restricted === false)
  })
  const paidIds = playable.flatMap(song => accessById.get(String(song.id))?.is_paid === true ? [song.id] : [])
  const purchased = await purchasedSongIds(viewer.id, paidIds)
  return playable.filter(song => accessById.get(String(song.id))?.is_paid === false || purchased.has(song.id))
}

function exportName(song: ExportSong) {
  const extension = song.song_path?.toLowerCase().endsWith(".m4a") ? "m4a" : "mp3"
  return `${song.id}-${getPlaylistSlug(song.title ?? "song").slice(0, 100)}.${extension}`
}

function playlistFolder(slug: string, id: string) {
  const safe = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 100
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug)
  return safe && !reserved ? slug : `${getPlaylistSlug(slug).slice(0, 65)}--${id}`
}

async function playlistFolders(songs: ExportSong[], viewer: { id: string | null }) {
  const folders = new Map<number, Set<string>>()
  if (!songs.length) return folders
  for (let from = 0; ; from += 200) {
    const { data, error } = await commerceAdmin.from("19_playlist_songs")
      .select("song_id,playlist:19_playlists!inner(id,slug,visibility,user_id)")
      .in("song_id", songs.map(song => song.id)).order("song_id").order("playlist_id").range(from, from + 199)
    if (error) throw error
    const rows = (data ?? []) as unknown as { song_id: number; playlist: { id: string; slug: string; visibility: string; user_id: string } }[]
    for (const { song_id, playlist } of rows) {
      if (playlist.visibility !== "public" && playlist.user_id !== viewer.id) continue
      const folder = playlistFolder(playlist.slug, playlist.id)
      const existing = folders.get(song_id) ?? new Set<string>()
      existing.add(folder)
      folders.set(song_id, existing)
    }
    if (rows.length < 200) return folders
  }
}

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
  const params = new URL(request.url).searchParams
  const cursor = params.get("after") ?? "0"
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
    const exportable = await eligibleSongs(page, viewer)
    const nextAfter = page.at(-1)?.id ?? null
    if (params.get("inventory") === "1") {
      const folders = await playlistFolders(exportable, viewer)
      const files = exportable.map(song => ({
        id: song.id,
        names: Array.from(folders.get(song.id) ?? ["Other Songs"], folder => `Songs/${folder}/${exportName(song)}`),
      }))
      return NextResponse.json({ files, nextAfter }, { headers: privateNoStore })
    }

    const urls = await signBackupDownloads("songs", exportable.map(song => song.song_path), 15 * 60)
    const files = exportable.flatMap(song => {
      const url = song.song_path && urls.get(song.song_path)
      if (!url) return []
      return [{ name: exportName(song), url }]
    })
    // Keep paging even when all playable songs on this page are excluded from export.
    return NextResponse.json({ files, skipped: exportable.length - files.length, nextAfter }, { headers: privateNoStore })
  } catch (error) {
    const unavailable = libraryUnavailableResponse(error)
    if (unavailable) return unavailable
    console.error("Could not prepare playable songs for export", error)
    return NextResponse.json({ error: "Could not prepare the song export. Try again." }, { status: 503, headers: privateNoStore })
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const ids = body?.ids as unknown
  if (!Array.isArray(ids) || !ids.length || ids.length > PAGE_SIZE || ids.some(id => !Number.isSafeInteger(id) || id < 1)) {
    return NextResponse.json({ error: "Invalid song export selection." }, { status: 400, headers: privateNoStore })
  }
  try {
    const viewer = await getViewer()
    const { data, error } = await commerceAdmin.from("19_songs").select("id,title,song_path").in("id", ids)
    if (error) throw error
    const songs = await eligibleSongs(data ?? [], viewer)
    const urls = await signBackupDownloads("songs", songs.map(song => song.song_path), 15 * 60)
    return NextResponse.json({ files: songs.flatMap(song => {
      const url = song.song_path && urls.get(song.song_path)
      return url ? [{ id: song.id, url }] : []
    }) }, { headers: privateNoStore })
  } catch (error) {
    return libraryUnavailableResponse(error) ?? NextResponse.json({ error: "Could not prepare song files. Try again." }, { status: 503, headers: privateNoStore })
  }
}
