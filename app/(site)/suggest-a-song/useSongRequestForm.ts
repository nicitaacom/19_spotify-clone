import { useEffect, useRef, useState } from "react"

import { songRequestResponseStatus } from "@/libs/songRequestClient"
import type { SongRequestActivity, SongRequestDraft, SongRequestQuota, SongRequestState } from "@/libs/songRequestInput"

import { deleteSongRequestDraft, loadSongRequestState, readSongRequestFiles, startSongRequestDraft, submitSongRequestDraft, uploadSongRequestDraftFiles } from "./songRequestSubmission"

type FormFeedback = { kind: "error"; message: string } | { kind: "sent" }
const draftRejectionStatuses = new Set([404, 409, 422, 429])

const requestErrorFeedback = (error: unknown): FormFeedback => ({
  kind: "error",
  message: error instanceof Error ? error.message : "The song suggestion could not be saved. Try again.",
})

export function useSongRequestForm() {
  const [state, setState] = useState<SongRequestState | null>(null)
  const [activity, setActivity] = useState<SongRequestActivity | null>(null)
  const [feedback, setFeedback] = useState<FormFeedback | null>(null)
  const draftId = useRef<string | null>(null)
  const isWorking = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    void loadSongRequestState(controller.signal).then(setState).catch(error => {
      if (!controller.signal.aborted) setFeedback(requestErrorFeedback(error))
    })
    return () => controller.abort()
  }, [])

  const beginActivity = (label: string) => {
    if (isWorking.current) return false
    isWorking.current = true
    setFeedback(null)
    setActivity({ label })
    return true
  }

  const endActivity = () => {
    isWorking.current = false
    setActivity(null)
  }

  const clearDraft = (quota: SongRequestQuota) => {
    draftId.current = null
    setState({ quota, draft: null })
  }

  const refreshSongSuggestionAllowance = async () => {
    if (!beginActivity("Checking allowance…")) return

    try {
      setState(await loadSongRequestState())
    } catch (error) {
      setFeedback(requestErrorFeedback(error))
    } finally {
      endActivity()
    }
  }

  const discardSongSuggestionDraft = async () => {
    if (!state?.draft || !beginActivity("Discarding draft…")) return false

    try {
      const { quota } = await deleteSongRequestDraft(state.draft.id)
      clearDraft(quota)
      return true
    } catch (error) {
      setFeedback(requestErrorFeedback(error))
      const latest = await loadSongRequestState().catch(() => null)
      if (latest) setState(latest)
      return false
    } finally {
      endActivity()
    }
  }

  const submitSongSuggestion = async (values: FormData) => {
    if (!state || state.quota.remaining === 0 || !beginActivity("Preparing suggestion…")) return false
    const files = readSongRequestFiles(values)
    let draft = state.draft
    let awaitingReceipt = false

    const finishSongSuggestion = (quota: SongRequestQuota) => {
      clearDraft(quota)
      setFeedback({ kind: "sent" })
      return true
    }

    const recordUploadedFile = (progress: SongRequestDraft) => {
      draft = progress
      setState(current => current && { ...current, draft: progress })
    }

    try {
      if (!draft) {
        draftId.current ??= crypto.randomUUID()
        const started = await startSongRequestDraft(draftId.current, values, files)
        if (started.submitted) return finishSongSuggestion(started.quota)
        draft = started.draft
        setState(started)
      }

      if (!draft) throw new Error("The upload draft closed. Start the suggestion again.")

      const id = draft.id
      await uploadSongRequestDraftFiles(draft, files, setActivity, recordUploadedFile)
      setActivity({ label: "Sending suggestion…" })
      awaitingReceipt = true
      const { quota } = await submitSongRequestDraft(id)
      return finishSongSuggestion(quota)
    } catch (error) {
      setFeedback(requestErrorFeedback(error))
      const unsure = awaitingReceipt && !draftRejectionStatuses.has(songRequestResponseStatus(error) ?? 0)
      const latest = await loadSongRequestState().catch(() => null)

      if (latest && (latest.draft || !unsure)) setState(latest)
      else if (draft) setState({ quota: state.quota, draft })
      // A lost receipt can be recovered by submitting the same draft again.
      if (!unsure && latest && !latest.draft) draftId.current = null
      return false
    } finally {
      endActivity()
    }
  }

  return { state, activity, feedback, submitSongSuggestion, discardSongSuggestionDraft, refreshSongSuggestionAllowance }
}
