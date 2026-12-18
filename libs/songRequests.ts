import "server-only"

import { commerceAdmin } from "@/libs/commerceAdmin"
import { errorText } from "@/libs/errorText"
import { songRequestJson } from "@/libs/songRequestHttp"
import { signSongRequestMedia } from "@/libs/songRequestMedia"
import { formatSongRequestDate } from "@/libs/songRequestQuota"
import {
  SONG_REQUEST_PAGE_SIZE,
  type SongRequestMedia,
  type SongRequestQuota,
  type SongRequestReviewItem,
  type SongRequestReviewStatus,
} from "@/libs/songRequestInput"

async function getSongRequestQuotas(userIds: string[]) {
  if (!userIds.length) return []
  const { data, error } = await commerceAdmin.rpc("get_song_request_quotas", { p_user_ids: userIds })
  if (error) throw error
  return data
}

export async function getSongRequestQuota(userId: string): Promise<SongRequestQuota> {
  const [quota] = await getSongRequestQuotas([userId])
  if (!quota) throw new Error("Supabase did not return the song request allowance.")
  return quota
}

export async function getSongRequestState(userId: string) {
  const [quota, { data: draft, error }] = await Promise.all([
    getSongRequestQuota(userId),
    commerceAdmin.rpc("get_song_request_draft", { p_user_id: userId }).maybeSingle(),
  ])
  if (error) throw error
  return { quota, draft }
}

export async function songRequestLimitResponse(userId: string) {
  const quota = await getSongRequestQuota(userId)
  return songRequestJson({ error: `You have used all five suggestions. Your allowance resets ${formatSongRequestDate(quota.resets_at)}.`, quota }, 429)
}

export async function getSongRequest(id: string) {
  const { data, error } = await commerceAdmin.from("19_song_requests")
    .select("id,user_id,status,submitted_at,audio_path,cover_path,published_song_id,published_at")
    .eq("id", id).maybeSingle()
  if (error) throw error
  return data
}

export async function listSongRequests(status: SongRequestReviewStatus, page: number) {
  const ascending = status === "pending"
  const offset = (page - 1) * SONG_REQUEST_PAGE_SIZE
  const { data, error, count, status: responseStatus } = await commerceAdmin.from("19_song_requests")
    .select("id,title,author,user_id,audio_url,audio_path,cover_path,submitted_at,published_song_id,published_at", { count: "exact" })
    .eq("status", status)
    .order("submitted_at", { ascending }).order("id", { ascending })
    .range(offset, offset + SONG_REQUEST_PAGE_SIZE - 1)

  if (responseStatus === 416 && page > 1) {
    const { count, error } = await commerceAdmin.from("19_song_requests")
      .select("id", { count: "exact", head: true }).eq("status", status)
    if (error) throw error
    return { items: [], quotasByUser: {}, total: count ?? 0 }
  }

  if (error) throw error

  const userIds = Array.from(new Set(data.flatMap(row => row.user_id ? [row.user_id] : [])))
  const mediaRows = status === "rejected" ? [] : data.filter(row => !row.published_at)
  const names = new Map<string, string>()
  const [quotas, media, users] = await Promise.all([
    getSongRequestQuotas(userIds),
    signSongRequestMedia(mediaRows).catch(error => {
      console.warn("Could not sign song request previews", errorText(error))
      return new Map<string, SongRequestMedia>()
    }),
    userIds.length ? commerceAdmin.from("19_users").select("id,full_name").in("id", userIds) : null,
  ])
  if (users?.error) throw users.error

  for (const user of users?.data ?? []) {
    if (user.full_name?.trim()) names.set(user.id, user.full_name.trim())
  }

  const items: SongRequestReviewItem[] = data.map(row => ({
    id: row.id,
    title: row.title,
    author: row.author,
    user_id: row.user_id,
    audio_url: row.audio_url,
    submitted_at: row.submitted_at,
    published_at: row.published_at,
    published_song_id: row.published_song_id,
    submitter: row.user_id ? names.get(row.user_id) ?? row.user_id : "Deleted account",
    media: media.get(row.id) ?? null,
  }))
  const quotasByUser = Object.fromEntries(quotas.map(quota => [quota.user_id, quota]))
  return { items, quotasByUser, total: count ?? 0 }
}
