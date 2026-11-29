import type { SongRequestQuota } from "@/libs/songRequestInput"

export const MONTHLY_SONG_REQUEST_LIMIT = 5

const utcDateTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC", hourCycle: "h23" })

export function formatSongRequestDate(timestamp: string) {
  return `${utcDateTime.format(new Date(timestamp))} UTC`
}

export function formatSongRequestAllowance(remaining: number) {
  return `${remaining} of ${MONTHLY_SONG_REQUEST_LIMIT} suggestions left`
}

export function estimateApprovalAllowance(quota: SongRequestQuota, submittedAt: string | null) {
  if (!submittedAt) return quota
  const submitted = Date.parse(submittedAt)
  const nextMonth = new Date(quota.resets_at)
  const monthStart = Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() - 1, 1)
  if (submitted < monthStart || submitted >= nextMonth.getTime()) return quota
  if (quota.last_reset_at && submitted <= Date.parse(quota.last_reset_at)) return quota
  return { ...quota, remaining: Math.min(quota.remaining + 1, MONTHLY_SONG_REQUEST_LIMIT) }
}

export function hasNewerSongRequestReset(confirmed: SongRequestQuota, incoming: SongRequestQuota) {
  if (!confirmed.last_reset_at || confirmed.resets_at !== incoming.resets_at) return false
  return !incoming.last_reset_at || Date.parse(confirmed.last_reset_at) > Date.parse(incoming.last_reset_at)
}
