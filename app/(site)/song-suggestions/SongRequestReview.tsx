"use client"

import type { SongRequestQuota, SongRequestReviewItem, SongRequestReviewStatus } from "@/libs/songRequestInput"

import SongRequestCard from "./SongRequestCard"
import SongRequestFeedback from "./SongRequestFeedback"
import { useSongRequestReview } from "./useSongRequestReview"

type Props = {
  items: SongRequestReviewItem[]
  quotasByUser: Record<string, SongRequestQuota>
  status: SongRequestReviewStatus
  fallbackPageHref?: string
}

export default function SongRequestReview({ items, quotasByUser: serverQuotas, status, fallbackPageHref }: Props) {
  const review = useSongRequestReview(items, serverQuotas, status, fallbackPageHref)
  return (
    <div className="space-y-3">
      {review.feedback && <SongRequestFeedback {...review.feedback} />}
      {review.error && <SongRequestFeedback kind="error" message={review.error} />}
      {review.activity && <p role="status" className="text-sm text-neutral-300">{review.activity.label}</p>}
      {!review.visibleItems.length && <p className="text-sm text-neutral-400">No {status} suggestions.</p>}
      {review.visibleItems.map(item => (
        <SongRequestCard
          key={item.id}
          item={item}
          status={status}
          quota={item.user_id ? review.quotasByUser[item.user_id] : undefined}
          disabled={Boolean(review.activity)}
          onReview={review.reviewSongSuggestion}
          onReset={review.resetListenerAllowance}
          onOpen={review.openApprovedSong}
        />
      ))}
    </div>
  )
}
