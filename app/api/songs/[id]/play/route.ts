import { NextResponse } from "next/server"
import { createRouteHandlerClient } from "@/libs/supabaseServer"
import { commerceAdmin as admin } from "@/libs/commerceAdmin"
import { getSongAccess } from "@/libs/playlistAccess"
import { commerceError } from "@/libs/commerceHttp"
import { isStorageObjectPath } from "@/libs/storageObjectPath"

const SIGNED_URL_SECONDS = 3600

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    if (!/^\d+$/.test(id)) return NextResponse.json({ error: "Song not found." }, { status: 404 })
    const { data: song, error } = await admin.from("19_songs").select("song_path").eq("id", Number(id)).maybeSingle()
    if (error) throw error
    const path = song?.song_path
    if (!isStorageObjectPath(path)) return NextResponse.json({ error: "Song not found." }, { status: 404 })
    const client = await createRouteHandlerClient()
    const {
      data: { user },
    } = await client.auth.getUser()
    const userId = user?.is_anonymous ? null : user?.id ?? null
    const access = (await getSongAccess([id], { id: userId })).get(id)

    if (!access?.can_play)
      return NextResponse.json(
        { error: access?.login_required ? "Sign in to listen to this song." : "Purchase a playlist containing this song to listen.", unlock_slug: access?.unlock_slug },
        { status: 403 }
      )

    // The browser reads the file from storage. A long file proxied through the worker hits Cloudflare error 1102.
    const download = new URL(request.url).searchParams.get("stream") === "download"
    const { data, error: signingError } = await admin.storage.from("songs").createSignedUrl(
      path,
      SIGNED_URL_SECONDS,
      download ? { download: true } : undefined,
    )
    if (signingError || !data?.signedUrl) throw signingError ?? new Error("Audio address was empty.")
    return NextResponse.json(
      { url: data.signedUrl, expires_at: Date.now() + SIGNED_URL_SECONDS * 1000 },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  } catch (error) {
    return commerceError(error, 503)
  }
}
