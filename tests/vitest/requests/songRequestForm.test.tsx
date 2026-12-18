import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, test, vi } from "vitest"

import SongRequestForm from "@/app/(site)/suggest-a-song/SongRequestForm"

const { uploadAsset } = vi.hoisted(() => ({ uploadAsset: vi.fn(async () => {}) }))
vi.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ user: { id: "listener" }, isLoading: false }) }))
vi.mock("@/libs/uploadSongRequestAsset", () => ({ uploadSongRequestAsset: uploadAsset }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  uploadAsset.mockClear()
})

test("retrying a lost submit response reuses the completed draft without uploading again", async () => {
  const BrowserFormData = FormData

  vi.stubGlobal("FormData", class extends BrowserFormData {
    constructor(form?: HTMLFormElement) {
      super(form)
      // user-event supplies the file list on the input in jsdom.
      for (const field of ["audio", "cover"]) {
        const file = form?.querySelector<HTMLInputElement>(`input[name="${field}"]`)?.files?.[0]
        if (file) this.set(field, file)
      }
    }
  })

  const quota = { user_id: "listener", remaining: 5, resets_at: "2027-01-01T00:00:00Z", last_reset_at: null }
  const updatedQuota = { ...quota, remaining: 4 }
  const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } })
  let draftId = ""
  let submissions = 0
  const send = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/song-requests" && init?.method === "POST") {
      const input = JSON.parse(String(init.body))
      draftId = input.id
      return json({ quota, submitted: false, draft: {
        id: draftId, title: input.title, author: input.author, audio_url: null,
        audio_path: "listener/audio.m4a", cover_path: "listener/cover.png", audio_uploaded: false, cover_uploaded: false,
      } })
    }

    if (url === "/api/song-requests") return json({ quota: submissions ? updatedQuota : quota, draft: null })
    expect(url).toBe(`/api/song-requests/${draftId}`)
    expect(init?.method).toBe("POST")
    submissions++
    if (submissions === 1) throw new Error("Connection interrupted.")
    return json({ quota: updatedQuota })
  })
  vi.stubGlobal("fetch", send)
  const user = userEvent.setup()
  render(<SongRequestForm />)

  await screen.findByText("5 of 5 suggestions left")
  await user.type(screen.getByRole("textbox", { name: "Title" }), "New track")
  await user.type(screen.getByRole("textbox", { name: "Artist" }), "New artist")
  await user.upload(screen.getByLabelText("Audio file"), new File(["audio"], "audio.m4a", { type: "audio/mp4" }))
  await user.upload(screen.getByLabelText("Cover image"), new File(["cover"], "cover.png", { type: "image/png" }))
  const form = screen.getByRole("button", { name: "Send suggestion" }).closest("form")!
  fireEvent.submit(form)

  expect((await screen.findByRole("alert")).textContent).toBe("Connection interrupted.")
  await waitFor(() => expect(screen.getAllByText("Uploaded")).toHaveLength(2))
  fireEvent.submit(form)

  expect(await screen.findByText("Suggestion sent for review.")).toBeTruthy()
  expect(screen.getByText("4 of 5 suggestions left")).toBeTruthy()
  expect(submissions).toBe(2)
  expect(uploadAsset).toHaveBeenCalledTimes(2)
})
