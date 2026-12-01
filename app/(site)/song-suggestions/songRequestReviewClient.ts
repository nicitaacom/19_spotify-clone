import useUploadModal from "@/hooks/useUploadModal"
import { fetchSongRequestJson, songRequestResponseStatus } from "@/libs/songRequestClient"
import type { SongRequestDecision, SongRequestMedia, SongRequestQuota, SongRequestReviewItem, SongRequestReviewStatus } from "@/libs/songRequestInput"
import { hasNewerSongRequestReset } from "@/libs/songRequestQuota"

const adminRequestPath = (id: string) => `/api/admin/song-requests/${id}`
type QuotaReceipt = { quota: SongRequestQuota | null }
type SavedReview = QuotaReceipt & { status: SongRequestReviewStatus }

async function recoverSongRequestReceipt(
  id: string,
  mutation: Promise<QuotaReceipt>,
  wasSaved: (review: SavedReview) => boolean,
  signal: AbortSignal,
  acceptMissing = false,
) {
  try {
    return await mutation
  } catch (error) {
    const status = songRequestResponseStatus(error)
    if (signal.aborted) throw error
    if (acceptMissing && status === 404) return { quota: null }
    if (status !== undefined && status < 500) throw error

    // A connection failure can hide the response after the database commits the change.
    const saved = await fetchSongRequestJson<SavedReview>(adminRequestPath(id), "Check saved suggestion", { signal }).catch(receiptError => {
      const missing = songRequestResponseStatus(receiptError) === 404
      return acceptMissing && missing ? { quota: null } : null
    })
    if (saved && (!("status" in saved) || wasSaved(saved))) return saved
    throw error
  }
}

export function sendSongRequestDecision(id: string, action: SongRequestDecision, signal: AbortSignal) {
  const label = action === "approve" ? "Approve song suggestion" : "Reject song suggestion"
  const mutation = fetchSongRequestJson<QuotaReceipt>(adminRequestPath(id), label, { method: "PATCH", body: { action } })
  return recoverSongRequestReceipt(id, mutation, saved => action === "approve" && saved.status === "approved", signal, action === "reject")
}

export function resetSongRequestAllowance(id: string, quota: SongRequestQuota, signal: AbortSignal) {
  const mutation = fetchSongRequestJson<QuotaReceipt>(`${adminRequestPath(id)}/reset-limit`, "Reset suggestion limit", {
    method: "POST", body: { resetsAt: quota.resets_at, lastResetAt: quota.last_reset_at },
  })
  return recoverSongRequestReceipt(id, mutation, saved => Boolean(saved.quota && hasNewerSongRequestReset(saved.quota, quota)), signal)
}

async function downloadSubmittedFile(asset: SongRequestMedia["audio"], label: string, signal: AbortSignal) {
  const response = await fetch(asset.url, { cache: "no-store", signal })
  if (!response.ok) throw new Error(`Could not load the submitted ${label}. Open Add a song from the Approved tab to try again.`)
  return new File([await response.blob()], asset.name, { type: asset.type })
}

export async function openSongRequestUpload(item: SongRequestReviewItem, signal: AbortSignal) {
  const media = await fetchSongRequestJson<SongRequestMedia>(`${adminRequestPath(item.id)}/media`, "Open suggested song files", { signal })
  if (signal.aborted) return
  const [audio, cover] = await Promise.all([downloadSubmittedFile(media.audio, "audio", signal), downloadSubmittedFile(media.cover, "cover", signal)])
  if (signal.aborted) return
  const { isOpen, openSongRequest } = useUploadModal.getState()
  if (isOpen) throw new Error("Close the open upload dialog, then open this suggestion from the Approved tab.")
  openSongRequest({ id: item.id, title: item.title, author: item.author, audio, cover })
}
