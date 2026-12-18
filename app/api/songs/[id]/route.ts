import { NextResponse } from "next/server"
import { commerceAdmin as admin } from "@/libs/commerceAdmin"
import { requireCommerceUser, commerceError } from "@/libs/commerceHttp"
import { getSafeStoragePath } from "@/libs/helpers"
import { isOwnerId } from "@/libs/getOwnerIds"
import { createRouteHandlerClient } from "@/libs/supabaseServer"
import { getSongAccess } from "@/libs/playlistAccess"
import { parseSongTags, songTagDatabaseError } from "@/libs/songTags"
import { explainTagWriteError } from "@/libs/songTagDatabase"
import { imageFileError } from "@/libs/imageFiles"
import { isStorageObjectPath } from "@/libs/storageObjectPath"

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    if (!/^\d+$/.test(id)) return NextResponse.json({ error: "Song not found." }, { status: 404 })
    const { data: song, error } = await admin
      .from("19_songs")
      .select("id, user_id, title, author, image_path, tags")
      .eq("id", Number(id))
      .maybeSingle()
    if (error) throw error
    if (!song) return NextResponse.json({ error: "Song not found." }, { status: 404 })

    const client = await createRouteHandlerClient()
    const {
      data: { user },
    } = await client.auth.getUser()
    const userId = user?.is_anonymous ? null : user?.id ?? null
    const access = (await getSongAccess([id], { id: userId })).get(id)

    if (!access?.can_play) {
      return NextResponse.json(
        { error: access?.login_required ? "Sign in to view this song." : "Purchase a playlist containing this song to view it." },
        { status: 403, headers: { "Cache-Control": "private, no-store" } },
      )
    }

    const { data: songRows, error: songRowError } = await admin
      .from("19_playlist_songs")
      .select("playlist_id")
      .eq("song_id", Number(id))
    if (songRowError) throw songRowError
    const playlistIds = (songRows ?? []).map(row => row.playlist_id)
    let href = ""

    if (playlistIds.length) {
      const { data: playlists, error: playlistError } = await admin
        .from("19_playlists")
        .select("slug, visibility")
        .in("id", playlistIds)
      if (playlistError) throw playlistError
      const openPlaylist = (playlists ?? []).find(playlist => playlist.visibility === "public" || playlist.visibility === "unlisted")
      if (openPlaylist?.slug) href = `/playlists/${encodeURIComponent(openPlaylist.slug)}?songId=${encodeURIComponent(id)}`
    }

    return NextResponse.json(
      { song: { ...song, id: String(song.id), song_path: "", href, ...access } },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  } catch (error) {
    return commerceError(error, 503)
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireCommerceUser()
  if (user instanceof NextResponse) return user

  try {
    const { id } = await params
    if (!/^\d+$/.test(id)) throw new Error("Invalid song.")
    const isForm = request.headers.get("content-type")?.includes("multipart/form-data")
    const input = isForm ? await request.formData() : await request.json()
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Expected song details.")
    const title = isForm ? input.get("title") : input.title
    const author = isForm ? input.get("author") : input.author
    const image = isForm ? input.get("image") : null
    const playlistId = isForm ? input.get("playlistId") : input.playlistId
    const paidValue = isForm ? input.get("isPaid") : input.isPaid
    const loginValue = isForm ? input.get("requiresLogin") : input.requiresLogin
    const hasTags = isForm ? input.has("tags") : Object.hasOwn(input, "tags")
    if (hasTags && !isOwnerId(user.id)) return NextResponse.json({ error: "Only the site administrator can change song tags." }, { status: 403 })
    const tags = hasTags ? parseSongTags(isForm ? input.get("tags") : input.tags) : undefined
    const tagsOnly = !isForm && tags !== undefined && Object.keys(input).length === 1

    if (!tagsOnly && (typeof title !== "string" || !title.trim() || typeof author !== "string" || !author.trim())) {
      throw new Error("Title and artist are required.")
    }

    if (image && !(image instanceof File)) throw new Error("Choose an image file.")

    if (image instanceof File) {
      const imageError = imageFileError(image)
      if (imageError) throw new Error(imageError)
    }

    if (playlistId && (typeof playlistId !== "string" || !/^[0-9a-f-]{36}$/i.test(playlistId) || !["true", "false", true, false].includes(paidValue))) {
      throw new Error("Invalid playlist access setting.")
    }

    const { data: song, error: songError } = await admin
      .from("19_songs")
      .select("image_path,user_id")
      .eq("id", Number(id))
      .maybeSingle()
    if (songError) throw songError
    if (!song) return NextResponse.json({ error: "Song not found." }, { status: 404 })

    if (song.user_id !== user.id && !isOwnerId(user.id)) {
      return NextResponse.json({ error: "You cannot edit this song." }, { status: 403 })
    }

    const { data: playlistRow, error: playlistRowError } = await admin
      .from("19_playlist_songs")
      .select("song_id")
      .eq("song_id", Number(id))
      .limit(1)
      .maybeSingle()
    if (playlistRowError) throw playlistRowError

    if (!playlistRow) {
      return NextResponse.json({ error: "Add this song to a playlist first." }, { status: 400 })
    }

    if (tagsOnly) {
      const { data: updated, error } = await admin.from("19_songs").update({ tags }).eq("id", Number(id)).select("tags").maybeSingle()

      if (error) {
        const tagError = await explainTagWriteError(error, tags)
        if (tagError) return NextResponse.json({ error: tagError }, { status: 400 })
        throw error
      }

      if (!updated) return NextResponse.json({ error: "Song not found." }, { status: 404 })
      return NextResponse.json({ tags: updated.tags })
    }

    if (loginValue != null && !["true", "false", true, false].includes(loginValue)) throw new Error("Invalid login access setting.")
    let previousAccess: { is_paid: boolean; requires_login: boolean } | null = null

    if (playlistId) {
      const [{ data: playlist, error: playlistError }, { data: membership, error: membershipError }, access] = await Promise.all([
        admin.from("19_playlists").select("user_id").eq("id", playlistId).maybeSingle(),
        admin.from("19_playlist_songs").select("song_id").eq("playlist_id", playlistId).eq("song_id", Number(id)).maybeSingle(),
        admin.from("19_song_access").select("is_paid,requires_login").eq("playlist_id", playlistId).eq("song_id", Number(id)).maybeSingle(),
      ])
      if (playlistError || membershipError || access.error) throw playlistError ?? membershipError ?? access.error

      if (!playlist || !membership || (playlist.user_id !== user.id && !(isOwnerId(user.id) && isOwnerId(playlist.user_id)))) {
        return NextResponse.json({ error: "Song is not in a manageable playlist." }, { status: 403 })
      }

      previousAccess = access.data ?? null
    }

    let imagePath: string | null = null

    if (image instanceof File) {
      if (!user.email) throw new Error("Missing account email.")
      imagePath = getSafeStoragePath({
        prefix: "image", value: title, uniqueId: crypto.randomUUID(), fileName: image.name, ownerEmail: user.email,
      })
      const { error } = await admin.storage.from("images").upload(imagePath, image, { upsert: false, contentType: image.type })
      if (error) throw error
    }

    if (playlistId) {
      const { error } = await admin.from("19_song_access").upsert({
        playlist_id: playlistId, song_id: Number(id), is_paid: paidValue === true || paidValue === "true",
        requires_login: loginValue == null ? Boolean(previousAccess?.requires_login) : loginValue === true || loginValue === "true",
      }, { onConflict: "playlist_id,song_id" })

      if (error) {
        if (imagePath) await admin.storage.from("images").remove([imagePath])
        throw error
      }
    }

    const { error: updateError } = await admin
      .from("19_songs")
      .update({ title: title.trim(), author: author.trim(), ...(imagePath ? { image_path: imagePath } : {}), ...(tags ? { tags } : {}) })
      .eq("id", Number(id))

    if (updateError) {
      if (playlistId) {
        if (previousAccess === null) {
          await admin.from("19_song_access").delete().eq("playlist_id", playlistId).eq("song_id", Number(id))
        } else {
          await admin.from("19_song_access").update(previousAccess).eq("playlist_id", playlistId).eq("song_id", Number(id))
        }
      }

      if (imagePath) await admin.storage.from("images").remove([imagePath])
      const tagError = await explainTagWriteError(updateError, tags ?? [])
      if (tagError) return NextResponse.json({ error: tagError }, { status: 400 })
      throw updateError
    }

    if (imagePath && isStorageObjectPath(song.image_path)) await admin.storage.from("images").remove([song.image_path])
    const { data: restrictedRows, error: restrictionError } = await admin.from("19_song_access")
      .select("song_id").eq("song_id", Number(id)).eq("requires_login", true).limit(1)
    if (restrictionError) console.error("Could not refresh song login requirement:", restrictionError.message)
    return NextResponse.json({
      success: true,
      image_path: imagePath ?? song.image_path,
      ...(!restrictionError ? { login_restricted: Boolean(restrictedRows?.length) } : {}),
    })
  } catch (error) {
    const tagError = songTagDatabaseError(error)
    return tagError ? NextResponse.json({ error: tagError }, { status: 400 }) : commerceError(error)
  }
}
