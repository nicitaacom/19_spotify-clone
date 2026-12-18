import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, test, vi } from "vitest"

import SongRequestReview from "@/app/(site)/song-suggestions/SongRequestReview"
import useUploadModal from "@/hooks/useUploadModal"
import type { SongRequestQuota, SongRequestReviewItem } from "@/libs/songRequestInput"

const { refresh, replace } = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace }) }))

const listenerQuota: SongRequestQuota = { user_id: "listener", remaining: 3, resets_at: "2026-12-01T00:00:00Z", last_reset_at: null }
const otherQuota: SongRequestQuota = { ...listenerQuota, user_id: "other", remaining: 2 }
const quotas = { listener: listenerQuota, other: otherQuota }
const requests: SongRequestReviewItem[] = [
  {
    id: "one",
    title: "First track",
    user_id: "listener"
  },
  {
    id: "two",
    title: "Second track",
    user_id: "listener"
  },
  {
    id: "three",
    title: "Other track",
    user_id: "other"
  },
].map(item => ({
  ...item, author: "Artist", audio_url: null, submitted_at: "2026-11-25T12:00:00Z",
  published_at: null, published_song_id: null, submitter: item.user_id === "listener" ? "Listener" : "Other listener", media: null,
}))

const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } })
const songCard = (title: string) => within(screen.getByRole("heading", { name: title }).closest("article")!)

function deferResponse() {
  let settle!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { settle = resolve })
  return { pending, settle }
}

afterEach(() => {
  cleanup()
  refresh.mockReset()
  replace.mockReset()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useUploadModal.getState().onClose()
})

test("reject removes the pending card immediately and restores it if the database rejects the write", async () => {
  const { pending, settle } = deferResponse()
  const fetchRequest = vi.fn().mockReturnValueOnce(pending)
    .mockResolvedValueOnce(response({ status: "pending", quota: listenerQuota }))
    .mockResolvedValueOnce(response({ status: "rejected", quota: listenerQuota }))
  vi.stubGlobal("fetch", fetchRequest)
  const user = userEvent.setup()
  render(<SongRequestReview items={requests} quotasByUser={quotas} status="pending" />)

  await user.click(songCard("First track").getByRole("button", { name: "Reject" }))
  expect(screen.queryByRole("heading", { name: "First track" })).toBeNull()
  expect(songCard("Second track").getByText("3 of 5 suggestions left")).toBeTruthy()
  await act(async () => settle(response({ error: "The database write failed." }, 500)))
  expect((await screen.findByRole("alert")).textContent).toContain("The database write failed.")
  expect(songCard("First track").getByText("3 of 5 suggestions left")).toBeTruthy()

  await user.click(songCard("First track").getByRole("button", { name: "Reject" }))
  const feedback = (await screen.findByText("Suggestion rejected.")).closest('[role="status"]')!
  expect(feedback.className).toContain("bg-rose-400/10")
  expect(feedback.className).toContain("text-neon")
  expect(feedback.querySelector("svg")).toBeTruthy()
  expect(screen.queryByRole("heading", { name: "First track" })).toBeNull()
  expect(refresh).toHaveBeenCalledOnce()
})

test("reviewing the final card on a later page returns to the previous page after saving", async () => {
  const { pending, settle } = deferResponse()
  vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(pending))
  const user = userEvent.setup()
  const previousPage = "/song-suggestions?status=pending"
  render(<SongRequestReview items={[requests[0]]} quotasByUser={quotas} status="pending" fallbackPageHref={previousPage} />)

  await user.click(songCard("First track").getByRole("button", { name: "Reject" }))
  expect(screen.queryByRole("heading", { name: "First track" })).toBeNull()
  expect(replace).not.toHaveBeenCalled()
  await act(async () => settle(response({ status: "rejected", quota: listenerQuota })))

  expect(replace).toHaveBeenCalledExactlyOnceWith(previousPage)
  expect(refresh).not.toHaveBeenCalled()
})

test("approve returns a slot immediately and keeps the confirmed decision if loading the upload dialog fails", async () => {
  const { pending, settle } = deferResponse()
  const fetchRequest = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(response({ error: "Media is unavailable." }, 500))
  vi.stubGlobal("fetch", fetchRequest)
  const user = userEvent.setup()
  render(<SongRequestReview items={requests} quotasByUser={quotas} status="pending" />)

  await user.click(songCard("First track").getByRole("button", { name: "Approve" }))
  expect(screen.queryByRole("heading", { name: "First track" })).toBeNull()
  expect(songCard("Second track").getByText("4 of 5 suggestions left")).toBeTruthy()
  expect(songCard("Other track").getByText("2 of 5 suggestions left")).toBeTruthy()
  await act(async () => settle(response({ status: "approved", quota: { ...listenerQuota, remaining: 4 } })))

  const feedback = (await screen.findByText("Suggestion approved.")).closest('[role="status"]')!
  expect(feedback.className).toContain("bg-emerald-400/10")
  expect(feedback.querySelector("svg")).toBeTruthy()
  expect((await screen.findByRole("alert")).textContent).toContain("Media is unavailable.")
  expect(songCard("Second track").getByText("4 of 5 suggestions left")).toBeTruthy()
  expect(screen.queryByRole("heading", { name: "First track" })).toBeNull()
})

test("a failed approval restores its pending card and rolls back the optimistic slot", async () => {
  const { pending, settle } = deferResponse()
  vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(response({ status: "pending", quota: listenerQuota })))
  const user = userEvent.setup()
  render(<SongRequestReview items={requests} quotasByUser={quotas} status="pending" />)

  await user.click(songCard("First track").getByRole("button", { name: "Approve" }))
  expect(songCard("Second track").getByText("4 of 5 suggestions left")).toBeTruthy()
  await act(async () => settle(response({ error: "Approval failed." }, 500)))
  expect((await screen.findByRole("alert")).textContent).toContain("Approval failed.")
  expect(songCard("First track").getByText("3 of 5 suggestions left")).toBeTruthy()
  expect(songCard("Second track").getByText("3 of 5 suggestions left")).toBeTruthy()
})

test("reset updates every card for the listener without confirmation and uses the confirmed allowance on later actions", async () => {
  const { pending, settle } = deferResponse()
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false)
  const quota = { ...listenerQuota, remaining: 5, last_reset_at: "2026-11-27T12:00:00Z" }
  const afterAnotherSubmission = { ...quota, remaining: 4 }
  const fetchRequest = vi.fn().mockReturnValueOnce(pending)
    .mockResolvedValueOnce(response({ error: "Database is unavailable." }, 500))
    .mockResolvedValueOnce(response({ status: "pending", quota: afterAnotherSubmission }))
  vi.stubGlobal("fetch", fetchRequest)
  const user = userEvent.setup()
  const { rerender } = render(<SongRequestReview items={requests} quotasByUser={quotas} status="pending" />)

  await user.click(songCard("First track").getByRole("button", { name: "Reset limit for Listener" }))
  expect(confirm).not.toHaveBeenCalled()
  expect(screen.getAllByText("5 of 5 suggestions left")).toHaveLength(2)
  expect(songCard("Other track").getByText("2 of 5 suggestions left")).toBeTruthy()
  await act(async () => settle(response({ quota })))
  expect(await screen.findByText("Listener has 5 of 5 suggestions left this month.")).toBeTruthy()
  expect(screen.getAllByText("5 of 5 suggestions left")).toHaveLength(2)

  rerender(<SongRequestReview items={[...requests]} quotasByUser={quotas} status="pending" />)
  expect(screen.getAllByText("5 of 5 suggestions left")).toHaveLength(2)
  expect(screen.getByText("Listener has 5 of 5 suggestions left this month.")).toBeTruthy()

  rerender(<SongRequestReview items={[...requests]} quotasByUser={{ ...quotas, listener: afterAnotherSubmission }} status="pending" />)
  expect(screen.getAllByText("4 of 5 suggestions left")).toHaveLength(2)
  expect(screen.getByText("Listener has 4 of 5 suggestions left this month.")).toBeTruthy()

  await waitFor(() => expect((songCard("Second track").getByRole("button", { name: "Reset limit for Listener" }) as HTMLButtonElement).disabled).toBe(false))
  await user.click(songCard("Second track").getByRole("button", { name: "Reset limit for Listener" }))
  expect(JSON.parse(fetchRequest.mock.calls[1][1].body)).toEqual({ resetsAt: quota.resets_at, lastResetAt: quota.last_reset_at })
  await screen.findByRole("alert")
  expect(screen.getAllByText("4 of 5 suggestions left")).toHaveLength(2)
})

test("a failed reset rolls back the allowance across every affected card", async () => {
  const { pending, settle } = deferResponse()
  vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(response({ status: "pending", quota: listenerQuota })))
  const user = userEvent.setup()
  render(<SongRequestReview items={requests} quotasByUser={quotas} status="pending" />)

  await user.click(songCard("First track").getByRole("button", { name: "Reset limit for Listener" }))
  expect(screen.getAllByText("5 of 5 suggestions left")).toHaveLength(2)
  await act(async () => settle(response({ error: "Reset failed." }, 500)))
  expect((await screen.findByRole("alert")).textContent).toContain("Reset failed.")
  expect(screen.getAllByText("3 of 5 suggestions left")).toHaveLength(2)
  expect(songCard("Other track").getByText("2 of 5 suggestions left")).toBeTruthy()
})

test("a lost rejection response keeps the card removed when the server deleted the request", async () => {
  const fetchRequest = vi.fn().mockRejectedValueOnce(new TypeError("Connection dropped"))
    .mockResolvedValueOnce(response({ error: "Suggestion not found." }, 404))
  vi.stubGlobal("fetch", fetchRequest)
  const user = userEvent.setup()
  render(<SongRequestReview items={requests} quotasByUser={quotas} status="pending" />)

  await user.click(songCard("First track").getByRole("button", { name: "Reject" }))
  expect(await screen.findByText("Suggestion rejected.")).toBeTruthy()
  expect(screen.queryByRole("heading", { name: "First track" })).toBeNull()
  expect(screen.queryByRole("alert")).toBeNull()
  expect(fetchRequest).toHaveBeenCalledTimes(2)
  expect(fetchRequest.mock.calls[1][1].method).toBeUndefined()
})

test("a rejected request can be deleted from the Rejected tab after a cleanup failure", async () => {
  const fetchRequest = vi.fn().mockResolvedValueOnce(response({ error: "Could not delete the cover." }, 500))
    .mockResolvedValueOnce(response({ status: "rejected", quota: listenerQuota }))
    .mockResolvedValueOnce(response({ status: "rejected", quota: listenerQuota }))
  vi.stubGlobal("fetch", fetchRequest)
  const user = userEvent.setup()
  render(<SongRequestReview items={[requests[0]]} quotasByUser={quotas} status="rejected" />)

  await user.click(songCard("First track").getByRole("button", { name: "Delete permanently" }))
  expect((await screen.findByRole("alert")).textContent).toContain("Could not delete the cover.")
  await user.click(songCard("First track").getByRole("button", { name: "Delete permanently" }))
  expect(await screen.findByText("Suggestion rejected.")).toBeTruthy()
  expect(screen.queryByRole("heading", { name: "First track" })).toBeNull()
})

test("a lost reset response recovers the saved allowance without resetting again", async () => {
  const savedQuota = { ...listenerQuota, remaining: 4, last_reset_at: "2026-11-26T12:00:00Z" }
  const fetchRequest = vi.fn().mockRejectedValueOnce(new TypeError("Connection dropped"))
    .mockResolvedValueOnce(response({ status: "pending", quota: savedQuota }))
  vi.stubGlobal("fetch", fetchRequest)
  const user = userEvent.setup()
  render(<SongRequestReview items={requests} quotasByUser={quotas} status="pending" />)

  await user.click(songCard("First track").getByRole("button", { name: "Reset limit for Listener" }))
  expect(await screen.findByText("Listener has 4 of 5 suggestions left this month.")).toBeTruthy()
  expect(screen.getAllByText("4 of 5 suggestions left")).toHaveLength(2)
  expect(fetchRequest).toHaveBeenCalledTimes(2)
  expect(fetchRequest.mock.calls[1][1].method).toBeUndefined()
})

const testNewAllowance = test.each([
  {
    event: "a reset",
    resetAt: "2026-11-27T12:00:00Z",
    nextMonth: listenerQuota.resets_at
  },
  {
    event: "the next UTC month",
    resetAt: null,
    nextMonth: "2027-01-01T00:00:00Z"
  },
])

testNewAllowance("$event updates the current allowance even if a stale queue includes the reviewed card", async ({ resetAt, nextMonth }) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response({ status: "rejected", quota: listenerQuota })))
  const user = userEvent.setup()
  const { rerender } = render(<SongRequestReview items={requests} quotasByUser={quotas} status="pending" />)
  await user.click(songCard("First track").getByRole("button", { name: "Reject" }))
  expect(await screen.findByText("Suggestion rejected.")).toBeTruthy()

  const newAllowance = { ...listenerQuota, remaining: 5, last_reset_at: resetAt, resets_at: nextMonth }
  rerender(<SongRequestReview items={[...requests]} quotasByUser={{ ...quotas, listener: newAllowance }} status="pending" />)
  expect(songCard("Second track").getByText("5 of 5 suggestions left")).toBeTruthy()
  expect(screen.queryByRole("heading", { name: "First track" })).toBeNull()
})

test("leaving the queue during a preview download keeps the upload modal closed", async () => {
  const { pending, settle } = deferResponse()
  const fetchRequest = vi.fn().mockReturnValueOnce(pending)
  vi.stubGlobal("fetch", fetchRequest)
  const user = userEvent.setup()
  const { unmount } = render(<SongRequestReview items={requests} quotasByUser={quotas} status="approved" />)

  await user.click(songCard("First track").getByRole("button", { name: "Open Add a song" }))
  expect(fetchRequest).toHaveBeenCalledTimes(1)
  const signal = fetchRequest.mock.calls[0][1].signal as AbortSignal
  unmount()
  await act(async () => settle(response({
    audio: { url: "https://storage.example.test/audio", name: "track.m4a", type: "audio/mp4" },
    cover: { url: "https://storage.example.test/cover", name: "cover.png", type: "image/png" },
  })))
  expect(signal.aborted).toBe(true)
  expect(fetchRequest).toHaveBeenCalledTimes(1)
  expect(useUploadModal.getState().isOpen).toBe(false)
})
