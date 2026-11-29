import { NextResponse } from "next/server"
import { commerceAdmin } from "@/libs/commerceAdmin"
import { getOwnerIds } from "@/libs/getOwnerIds"
import { getPlaylistSlug } from "@/libs/helpers"
import { getViewer } from "@/libs/playlistAccess"
import { libraryUnavailableResponse, privateNoStore } from "@/libs/commerceHttp"
import { signBackupDownloads } from "../backupData"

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
    const urls = await signBackupDownloads("songs", page.map(song => song.song_path), 15 * 60)
    const files = page.flatMap(song => {
      const url = urls.get(song.song_path)
      if (!url) return []
      const extension = song.song_path.toLowerCase().endsWith(".m4a") ? "m4a" : "mp3"
      const name = `${song.id}-${getPlaylistSlug(song.title ?? "song").slice(0, 100)}.${extension}`
      return [{ name, url }]
    })
    // The cursor comes from an entitled row. An empty page ends the scan without revealing hidden IDs.
    return NextResponse.json({ files, skipped: page.length - files.length, nextAfter: page.at(-1)?.id ?? null }, { headers: privateNoStore })
  } catch (error) {
    const unavailable = libraryUnavailableResponse(error)
    if (unavailable) return unavailable
    console.error("Could not prepare playable songs for export", error)
    return NextResponse.json({ error: "Could not prepare the song export. Try again." }, { status: 503, headers: privateNoStore })
  }
}
