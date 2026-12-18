import { useRef, type FormEvent } from "react"

import Button from "@/components/Button"
import { formatSongRequestAllowance, formatSongRequestDate } from "@/libs/songRequestQuota"

import SongRequestFields from "./SongRequestFields"
import { useSongRequestForm } from "./useSongRequestForm"


function useSongRequestSubmission() {
  const { state, activity, feedback, submitSongSuggestion, discardSongSuggestionDraft, refreshSongSuggestionAllowance } = useSongRequestForm()
  const formRef = useRef<HTMLFormElement>(null)

  const handleSongSuggestionSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    if (await submitSongSuggestion(new FormData(form))) form.reset()
  }

  const handleDiscardSongDraft = async () => {
    if (await discardSongSuggestionDraft()) formRef.current?.reset()
  }

  return {
    state, activity, feedback, refreshSongSuggestionAllowance,
    formRef, handleSongSuggestionSubmit, handleDiscardSongDraft,
  }
}

export default function SongRequestSubmissionForm() {
  const {
    state, activity, feedback, refreshSongSuggestionAllowance,
    formRef, handleSongSuggestionSubmit, handleDiscardSongDraft,
  } = useSongRequestSubmission()

  const quota = state?.quota
  const draft = state?.draft ?? null
  const isExhausted = quota?.remaining === 0
  const isWorking = Boolean(activity)
  const error = feedback?.kind === "error" ? feedback.message : ""

  return (
    <>
      {quota ? (
        <p className="text-sm text-neutral-300">
          <span className="font-medium text-white">{formatSongRequestAllowance(quota.remaining)}</span>
          {` · Resets ${formatSongRequestDate(quota.resets_at)}`}
        </p>
      ) : !error && <p role="status" className="text-sm text-neutral-300">Checking your allowance…</p>}
      {error && <p role="alert" className="mt-3 break-words text-sm text-red-300">{error}</p>}
      {feedback?.kind === "sent" && <p role="status" className="mt-3 text-sm text-neon">Suggestion sent for review.</p>}
      {(isExhausted || (!quota && error)) && (
        <Button className="w-fit rounded-md border-white/15 bg-elevated px-4 py-2 text-sm text-white hover:bg-white/10 hover:shadow-none mt-3" onClick={refreshSongSuggestionAllowance} disabled={isWorking}>Check allowance</Button>
      )}

      <form ref={formRef} onSubmit={handleSongSuggestionSubmit} className="mt-5 rounded-lg border border-white/10 bg-elevated/40 p-4 sm:p-5">
        <SongRequestFields draft={draft} disabled={isWorking} />
        {activity?.percent !== undefined && (
          <progress className="mt-4 block h-2 w-full accent-neon" value={activity.percent} max={100} aria-label={activity.label} />
        )}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button type="submit" className="w-auto rounded-md px-4 py-2" disabled={isWorking || !quota || isExhausted}>
            {activity?.label ?? "Send suggestion"}
          </Button>
          {draft && <Button className="w-fit rounded-md border-white/15 bg-elevated px-4 py-2 text-sm text-white hover:bg-white/10 hover:shadow-none" disabled={isWorking} onClick={handleDiscardSongDraft}>Discard draft</Button>}
        </div>
      </form>
    </>
  )
}
