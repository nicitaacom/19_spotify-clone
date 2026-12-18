import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import Link from "next/link"
import { SiteBackupModal } from "@/app/features/backup/SiteBackupModal"
import { TransferGuard, TransferProgress } from "@/app/features/backup/TransferProgress"
import useDbBackupModal from "@/app/features/backup/useDbBackupModal"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

afterEach(() => {
  cleanup()
  const transferState = useDbBackupModal.getState()
  if (transferState.transferActive !== false) transferState.setTransferActive(false)
  useDbBackupModal.getState().onClose()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

test("active transfers show progress and block closing the tab and ordinary SPA links", () => {
  const { rerender } = render(<><TransferGuard /><Link href="/playlists">Playlists</Link></>)
  act(() => useDbBackupModal.getState().setTransferActive(true))
  rerender(<><TransferGuard /><Link href="/playlists">Playlists</Link><TransferProgress label="Uploading backup" completed={24} total={100} /></>)
  expect(screen.getByText(/keep this tab open and stay on this page/i)).toBeTruthy()
  const progress = screen.getByRole("progressbar", { name: "Uploading backup" }) as HTMLProgressElement
  expect(progress.value).toBe(24)
  expect(progress.max).toBe(100)
  const leaving = new Event("beforeunload", { cancelable: true })
  window.dispatchEvent(leaving)
  expect(leaving.defaultPrevented).toBe(true)
  const click = new MouseEvent("click", { cancelable: true, bubbles: true })
  fireEvent(screen.getByRole("link", { name: "Playlists" }), click)
  expect(click.defaultPrevented).toBe(true)
  act(() => useDbBackupModal.getState().setTransferActive(false))
  const after = new Event("beforeunload", { cancelable: true })
  window.dispatchEvent(after)
  expect(after.defaultPrevented).toBe(false)
})

test("an already uploaded restore shows the date, destination and explicit replacement action", async () => {
  const job = { id: "restore-job", stage: "review", kind: "import", createdAt: "2026-11-30T12:00:00Z", destination: "Test library" }
  sessionStorage.setItem("music-site-backup-job", JSON.stringify({ job, statusToken: "fixture" }))
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ job }))))
  useDbBackupModal.getState().onOpen()
  render(<SiteBackupModal canAdminister />)
  expect(await screen.findByRole("button", { name: "Replace database and media" })).toBeTruthy()
  expect(screen.getByText("Test library")).toBeTruthy()
  expect(screen.getByText(/changes made after the backup will be removed/i)).toBeTruthy()
})
