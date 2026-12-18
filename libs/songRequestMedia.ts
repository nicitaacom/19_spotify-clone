import "server-only"

import { commerceAdmin } from "@/libs/commerceAdmin"
import { errorText } from "@/libs/errorText"
import { songRequestAssetKinds, songRequestAssetRules, songRequestAssetType, type SongRequestAssetKind, type SongRequestMedia } from "@/libs/songRequestInput"

const PREVIEW_SECONDS = 900
type RequestAssetPaths = { id: string; audio_path: string; cover_path: string }

async function signSongRequestAssets(kind: SongRequestAssetKind, paths: string[]) {
  const urls = new Map<string, string>()
  if (!paths.length) return urls
  const { data, error } = await commerceAdmin.storage.from(songRequestAssetRules[kind].bucket).createSignedUrls(paths, PREVIEW_SECONDS)
  if (error) throw error

  for (const entry of data) {
    if (entry.path && entry.signedUrl && !entry.error) urls.set(entry.path, entry.signedUrl)
  }

  return urls
}

function describeAsset(kind: SongRequestAssetKind, path: string, urls: Map<string, string>) {
  const url = urls.get(path)
  const name = path.split("/").pop() ?? ""
  const type = songRequestAssetType(kind, name.split(".").pop() ?? "")
  return url && type ? { url, name, type } : null
}

export async function signSongRequestMedia(requests: RequestAssetPaths[]) {
  const [audioUrls, coverUrls] = await Promise.all([
    signSongRequestAssets("audio", requests.map(row => row.audio_path)),
    signSongRequestAssets("cover", requests.map(row => row.cover_path)),
  ])
  const media = new Map<string, SongRequestMedia>()

  for (const row of requests) {
    const audio = describeAsset("audio", row.audio_path, audioUrls)
    const cover = describeAsset("cover", row.cover_path, coverUrls)
    if (audio && cover) media.set(row.id, { audio, cover })
  }

  return media
}

async function removeSongRequestAssets(row: RequestAssetPaths) {
  const results = await Promise.allSettled(songRequestAssetKinds.map(async kind => {
    const { error } = await commerceAdmin.storage.from(songRequestAssetRules[kind].bucket).remove([row[`${kind}_path`]])
    if (error) throw error
  }))
  const failed = results.find(result => result.status === "rejected")
  if (failed?.status === "rejected") throw failed.reason
}

async function deleteRejectedSongRequest(id: string) {
  const { data, error } = await commerceAdmin.from("19_song_requests")
    .delete().eq("id", id).eq("status", "rejected").select("id").maybeSingle()
  if (error) throw error
  return Boolean(data)
}

export async function purgeRejectedSongRequest(id: string) {
  const { data: row, error } = await commerceAdmin.from("19_song_requests")
    .select("id,audio_path,cover_path,media_deleted_at").eq("id", id).eq("status", "rejected").maybeSingle()
  if (error) throw error
  if (!row) return

  if (!row.media_deleted_at) await removeSongRequestAssets(row)
  await deleteRejectedSongRequest(id)
}

export async function cleanupSongRequestMedia(id?: string) {
  try {
    const { data, error } = await commerceAdmin.rpc("claim_song_request_cleanup", id ? { p_id: id } : {})
    if (error) throw error

    const results = await Promise.allSettled(data.map(async row => {
      await removeSongRequestAssets(row)
      const deleted = await deleteRejectedSongRequest(row.id)
      if (deleted) return
      const { error: updateError } = await commerceAdmin.from("19_song_requests")
        .update({ media_deleted_at: new Date().toISOString() }).eq("id", row.id)
      if (updateError) throw updateError
    }))

    for (const result of results) {
      if (result.status === "rejected") console.warn("Song request media cleanup will retry", errorText(result.reason))
    }
  } catch (error) {
    console.warn("Song request media cleanup will retry", errorText(error))
  }
}
