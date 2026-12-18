import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import useUploadModal from "@/hooks/useUploadModal"
import { fetchSongRequestJson, songRequestResponseStatus } from "@/libs/songRequestClient"
import type { SongRequestDecision, SongRequestMedia, SongRequestQuota, SongRequestReviewItem, SongRequestReviewStatus } from "@/libs/songRequestInput"
import { estimateApprovalAllowance, formatSongRequestAllowance, hasNewerSongRequestReset, MONTHLY_SONG_REQUEST_LIMIT } from "@/libs/songRequestQuota"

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

function sendSongRequestDecision(id: string, action: SongRequestDecision, signal: AbortSignal) {
  const label = action === "approve" ? "Approve song suggestion" : "Reject song suggestion"
  const mutation = fetchSongRequestJson<QuotaReceipt>(adminRequestPath(id), label, { method: "PATCH", body: { action } })
  return recoverSongRequestReceipt(id, mutation, saved => action === "approve" && saved.status === "approved", signal, action === "reject")
}

function resetSongRequestAllowance(id: string, quota: SongRequestQuota, signal: AbortSignal) {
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

async function openSongRequestUpload(item: SongRequestReviewItem, signal: AbortSignal) {
  const media = await fetchSongRequestJson<SongRequestMedia>(`${adminRequestPath(item.id)}/media`, "Open suggested song files", { signal })
  if (signal.aborted) return
  const [audio, cover] = await Promise.all([downloadSubmittedFile(media.audio, "audio", signal), downloadSubmittedFile(media.cover, "cover", signal)])
  if (signal.aborted) return
  const { isOpen, openSongRequest } = useUploadModal.getState()
  if (isOpen) throw new Error("Close the open upload dialog, then open this suggestion from the Approved tab.")
  openSongRequest({ id: item.id, title: item.title, author: item.author, audio, cover })
}

type ReviewDecisionFeedback = { kind: "approved" | "rejected"; message: string }
type FeedbackState = ReviewDecisionFeedback | { kind: "reset"; submitter: string; quota: SongRequestQuota }
export type ReviewFeedback = { kind: FeedbackState["kind"]; message: string }
type Activity = { label: string; hiddenId?: string; quota?: SongRequestQuota }
type ConfirmedQuota = { quota: SongRequestQuota; reviewedId?: string }
type QueueChanges = { source: SongRequestReviewItem[]; reviewed: ReadonlySet<string>; quotas: Record<string, ConfirmedQuota> }
type QueueAction = { kind: SongRequestDecision } | { kind: "reset"; quota: SongRequestQuota }

const actionLabels: Record<QueueAction["kind"], string> = {
  approve: "Approving suggestion…", reject: "Rejecting suggestion…", reset: "Resetting allowance…",
}

export function useSongRequestReview(
  items: SongRequestReviewItem[],
  serverQuotas: Record<string, SongRequestQuota>,
  status: SongRequestReviewStatus,
  fallbackPageHref?: string,
) {
  const router = useRouter()
  const activeRequest = useRef<AbortController | null>(null)
  const [activity, setActivity] = useState<Activity | null>(null)
  const [confirmed, setConfirmed] = useState<QueueChanges>(() => ({ source: items, reviewed: new Set(), quotas: {} }))
  const [notice, setNotice] = useState<FeedbackState | null>(null)
  const [error, setError] = useState("")

  useEffect(() => () => {
    activeRequest.current?.abort()
    activeRequest.current = null
  }, [])

  const visibleItems = status === "approved"
    ? items
    : items.filter(item => item.id !== activity?.hiddenId && !confirmed.reviewed.has(item.id))

  const quotasByUser = { ...serverQuotas }

  if (confirmed.source !== items) {
    const quotas = Object.fromEntries(Object.entries(confirmed.quotas).filter(([userId, receipt]) => {
      const incoming = serverQuotas[userId]
      if (!incoming) return true
      const staleReview = status === "pending" && items.some(item => item.id === receipt.reviewedId)
      const sameAllowancePeriod = receipt.quota.resets_at === incoming.resets_at && receipt.quota.last_reset_at === incoming.last_reset_at
      return (staleReview && sameAllowancePeriod) || hasNewerSongRequestReset(receipt.quota, incoming)
    }))
    setConfirmed({ ...confirmed, source: items, quotas })
  }

  for (const [userId, receipt] of Object.entries(confirmed.quotas)) quotasByUser[userId] = receipt.quota
  if (activity?.quota) quotasByUser[activity.quota.user_id] = activity.quota

  const feedback: ReviewFeedback | null = notice?.kind === "reset" ? {
    kind: notice.kind,
    message: `${notice.submitter} has ${formatSongRequestAllowance((quotasByUser[notice.quota.user_id] ?? notice.quota).remaining)} this month.`,
  } : notice

  const beginReviewActivity = (nextActivity: Activity) => {
    if (activeRequest.current) return null
    const controller = new AbortController()
    activeRequest.current = controller
    setError("")
    setNotice(null)
    setActivity(nextActivity)
    return controller
  }

  const endReviewActivity = (controller: AbortController) => {
    if (activeRequest.current !== controller) return
    activeRequest.current = null
    setActivity(null)
  }

  const performQueueAction = async (item: SongRequestReviewItem, action: QueueAction) => {
    const quota = item.user_id ? quotasByUser[item.user_id] : undefined
    const hiddenId = action.kind === "reset" ? undefined : item.id
    const pageAfterReview = hiddenId && visibleItems.length === 1 ? fallbackPageHref : undefined
    let estimatedQuota: SongRequestQuota | undefined
    if (action.kind === "reset") estimatedQuota = { ...action.quota, remaining: MONTHLY_SONG_REQUEST_LIMIT }
    if (action.kind === "approve" && quota) estimatedQuota = estimateApprovalAllowance(quota, item.submitted_at)
    const controller = beginReviewActivity({ label: actionLabels[action.kind], hiddenId, quota: estimatedQuota })
    if (!controller) return

    let refreshQueue = false

    try {
      const result = action.kind === "reset"
        ? await resetSongRequestAllowance(item.id, action.quota, controller.signal)
        : await sendSongRequestDecision(item.id, action.kind, controller.signal)
      if (controller.signal.aborted) return
      refreshQueue = true

      setConfirmed(previous => {
        const reviewed = new Set(previous.reviewed)
        if (hiddenId) reviewed.add(hiddenId)
        const confirmedQuotas = { ...previous.quotas }
        if (result.quota) confirmedQuotas[result.quota.user_id] = { quota: result.quota, reviewedId: hiddenId }
        return { ...previous, reviewed, quotas: confirmedQuotas }
      })

      if (action.kind === "reset") {
        if (result.quota) setNotice({ kind: "reset", submitter: item.submitter, quota: result.quota })
        return
      }

      setNotice(action.kind === "approve"
        ? { kind: "approved", message: "Suggestion approved." }
        : { kind: "rejected", message: "Suggestion rejected." })

      if (action.kind === "approve") {
        setActivity({ label: "Opening Add a song…" })
        await openSongRequestUpload(item, controller.signal)
      }
    } catch (error) {
      if (controller.signal.aborted) return
      setError(error instanceof Error ? error.message : "Could not update the suggestion. Try again.")
      refreshQueue ||= songRequestResponseStatus(error) === 409
    } finally {
      if (refreshQueue && !controller.signal.aborted) {
        if (pageAfterReview) router.replace(pageAfterReview)
        else router.refresh()
      }

      endReviewActivity(controller)
    }
  }

  const reviewSongSuggestion = (item: SongRequestReviewItem, decision: SongRequestDecision) => performQueueAction(item, { kind: decision })

  const resetListenerAllowance = (item: SongRequestReviewItem) => {
    const quota = item.user_id ? quotasByUser[item.user_id] : undefined
    if (quota) return performQueueAction(item, { kind: "reset", quota })
  }

  const openApprovedSong = async (item: SongRequestReviewItem) => {
    const controller = beginReviewActivity({ label: "Opening Add a song…" })
    if (!controller) return

    try {
      await openSongRequestUpload(item, controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Could not open Add a song. Try again from the Approved tab.")
    } finally {
      endReviewActivity(controller)
    }
  }

  return { visibleItems, quotasByUser, activity, feedback, error, reviewSongSuggestion, resetListenerAllowance, openApprovedSong }
}
