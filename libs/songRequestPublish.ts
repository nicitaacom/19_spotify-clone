import "server-only"

import type { Database } from "@/app/interfaces/types_db"
import { commerceAdmin } from "@/libs/commerceAdmin"
import { songRequestError, songRequestJson } from "@/libs/songRequestHttp"
import { cleanupSongRequestMedia } from "@/libs/songRequestMedia"
import { explainTagWriteError } from "@/libs/songTagDatabase"

type PublicationArgs = Database["public"]["Functions"]["publish_requested_song"]["Args"]

function hasDatabaseOutcome(code: string) {
  return /^[A-Z0-9]{5}$/.test(code) || code === "PGRST202"
}

async function removeCatalogFiles(audio?: string | null, cover?: string | null) {
  await Promise.allSettled([
    ...(audio ? [commerceAdmin.storage.from("songs").remove([audio])] : []),
    ...(cover ? [commerceAdmin.storage.from("images").remove([cover])] : []),
  ])
}

export async function publishSongRequestUpload(args: PublicationArgs, previousCoverPath?: string | null) {
  const publish = () => commerceAdmin.rpc("publish_requested_song", args).single()
  let result = await publish()

  if (result.error && !hasDatabaseOutcome(result.error.code)) {
    // A lost response may have committed. The request lock and upload ID make this retry safe.
    result = await publish()
  }

  if (result.error) {
    if (hasDatabaseOutcome(result.error.code)) await removeCatalogFiles(args.p_song_path, args.p_image_path)
    const tagError = await explainTagWriteError(result.error, args.p_tags)
    if (tagError) return songRequestJson({ error: tagError }, 400)
    return songRequestError(result.error)
  }

  if (result.data.used_uploaded_files) {
    await removeCatalogFiles(args.p_previous_song_path, previousCoverPath)
  } else {
    await removeCatalogFiles(args.p_song_path, args.p_image_path)
  }

  await cleanupSongRequestMedia(args.p_id)
  return songRequestJson({ success: true, id: result.data.catalog_song_id, replaced: args.p_replace_song_id === result.data.catalog_song_id })
}
