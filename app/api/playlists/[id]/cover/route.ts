import { NextResponse } from "next/server"
import uniqid from "uniqid"

import { commerceAdmin as admin } from "@/libs/commerceAdmin"
import { isId, requireCommerceUser } from "@/libs/commerceHttp"
import { errorText } from "@/libs/errorText"
import { isOwnerId } from "@/libs/getOwnerIds"
import { getSafeStoragePath, slugifyFilePart } from "@/libs/helpers"
import { imageFileError } from "@/libs/imageFiles"
import { isStorageObjectPath } from "@/libs/storageObjectPath"

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireCommerceUser()
  if (user instanceof NextResponse) return user

  try {
    const { id } = await params
    if (!isId(id)) return NextResponse.json({ error: "Invalid playlist." }, { status: 400 })
    if (!user.email) return NextResponse.json({ error: "Missing account email" }, { status: 400 })

    const { data: playlist, error: playlistError } = await admin
      .from("19_playlists")
      .select("user_id, title, cover_image_path")
      .eq("id", id)
      .maybeSingle()
    if (playlistError) return NextResponse.json({ error: errorText(playlistError) }, { status: 400 })

    if (!playlist || (playlist.user_id !== user.id && !(isOwnerId(user.id) && isOwnerId(playlist.user_id)))) {
      return NextResponse.json({ error: "Playlist not found." }, { status: 404 })
    }

    const formData = await request.formData()
    const image = formData.get("image")
    if (!(image instanceof File)) return NextResponse.json({ error: "Missing: image" }, { status: 400 })
    const rejectedImage = imageFileError(image)
    if (rejectedImage) return NextResponse.json({ error: rejectedImage }, { status: 400 })

    const imagePath = getSafeStoragePath({
      prefix: "cover",
      value: playlist.title,
      uniqueId: uniqid(),
      fileName: image.name,
      ownerEmail: user.email,
    })
    const { error: uploadError } = await admin.storage.from("images").upload(imagePath, image, {
      cacheControl: "3600",
      upsert: false,
      contentType: image.type.toLowerCase(),
    })
    if (uploadError) return NextResponse.json({ error: `Cover storage upload failed. ${errorText(uploadError)}` }, { status: 400 })

    const previousCover = playlist.cover_image_path
    const update = admin.from("19_playlists").update({ cover_image_path: imagePath }).eq("id", id)
    const { data: updated, error: updateError } = await (previousCover === null
      ? update.is("cover_image_path", null)
      : update.eq("cover_image_path", previousCover)).select("id").maybeSingle()

    if (updateError || !updated) {
      await admin.storage.from("images").remove([imagePath])
      if (updateError) return NextResponse.json({ error: errorText(updateError) }, { status: 400 })
      return NextResponse.json({ error: "The playlist cover changed. Refresh before replacing it." }, { status: 409 })
    }
    // Older clients could write arbitrary cover paths. Delete only an unreferenced cover from this uploader's folder.
    if (isStorageObjectPath(previousCover) && previousCover.startsWith(`${slugifyFilePart(user.email)}/cover-`)) {
      const { data: owners, error } = await admin.rpc("library_storage_owners", { p_bucket: "images", p_path: previousCover })
      if (!error && owners?.length === 0) await admin.storage.from("images").remove([previousCover])
    }

    return NextResponse.json({ cover_image_path: imagePath })
  } catch (error) {
    return NextResponse.json({ error: errorText(error) }, { status: 500 })
  }
}
