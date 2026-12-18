import Button from "@/components/Button"
import type { SongRequestDecision, SongRequestQuota, SongRequestReviewItem, SongRequestReviewStatus } from "@/libs/songRequestInput"
import { formatSongRequestAllowance, formatSongRequestDate } from "@/libs/songRequestQuota"

import SongRequestPreview from "./SongRequestPreview"


type Props = {
  item: SongRequestReviewItem
  status: SongRequestReviewStatus
  quota?: SongRequestQuota
  disabled: boolean
  onReview: (item: SongRequestReviewItem, decision: SongRequestDecision) => void
  onReset: (item: SongRequestReviewItem) => void
  onOpen: (item: SongRequestReviewItem) => void
}

export default function SongRequestCard({ item, status, quota, disabled, onReview, onReset, onOpen }: Props) {
  return (
    <article className="min-w-0 space-y-3 rounded-lg border border-white/10 bg-elevated/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 break-words">
          <h2 className="font-semibold">{item.title}</h2>
          <p className="text-sm text-neutral-300">{item.author}</p>
        </div>
        {item.published_at && <p className="text-sm text-neon">{item.published_song_id ? "Added" : "Added · removed from catalog"}</p>}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 break-words text-xs text-neutral-400">
        <p title={item.user_id ?? undefined} className="min-w-0">Submitted by <span className="text-neutral-200">{item.submitter}</span></p>
        {item.submitted_at && <time dateTime={item.submitted_at}>{formatSongRequestDate(item.submitted_at)}</time>}
        {quota && <p>{formatSongRequestAllowance(quota.remaining)}</p>}
      </div>
      {status !== "rejected" && !item.published_at && (
        <SongRequestPreview key={item.media?.audio.url ?? "unavailable"} media={item.media} title={item.title} />
      )}
      {item.audio_url && (
        <a href={item.audio_url} target="_blank" rel="noreferrer" className="block w-fit text-sm text-neon underline-offset-2 hover:underline">Open source audio link</a>
      )}
      <div className="flex flex-wrap gap-2">
        {status === "pending" && (
          <>
            <Button className="w-auto rounded-md px-3 py-2 text-sm" disabled={disabled} onClick={() => onReview(item, "approve")}>Approve</Button>
            <Button className="w-auto rounded-md px-3 py-2 text-sm border-white/15 bg-elevated text-white hover:bg-white/10 hover:shadow-none" disabled={disabled} onClick={() => onReview(item, "reject")}>Reject</Button>
          </>
        )}
        {status === "approved" && !item.published_at && (
          <Button className="w-auto rounded-md px-3 py-2 text-sm" disabled={disabled} onClick={() => onOpen(item)}>Open Add a song</Button>
        )}
        {status === "rejected" && (
          <Button className="w-auto rounded-md px-3 py-2 text-sm border-white/15 bg-elevated text-white hover:bg-white/10 hover:shadow-none" disabled={disabled} onClick={() => onReview(item, "reject")}>Delete permanently</Button>
        )}
        {quota && (
          <Button className="w-auto rounded-md px-3 py-2 text-sm border-white/15 bg-elevated text-white hover:bg-white/10 hover:shadow-none" disabled={disabled} onClick={() => onReset(item)} aria-label={`Reset limit for ${item.submitter}`}>Reset limit</Button>
        )}
      </div>
    </article>
  )
}
