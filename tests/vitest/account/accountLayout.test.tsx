import { afterEach, expect, test, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { LayoutPreferenceProvider } from "@/app/providers/LayoutPreferenceProvider"
import AccountContent from "@/app/(site)/account/components/AccountContent"
import Header from "@/components/Header"
import { LAYOUT_COOKIE, readLayoutPreset } from "@/libs/layoutPreference"
import useExclusivePlaybackPreferenceStore from "@/hooks/useExclusivePlaybackPreference"
import { PlayableSongTransfer } from "@/app/features/backup/PlayableSongExport"
import useDbBackupModal from "@/app/features/backup/useDbBackupModal"

const fixture = vi.hoisted(() => ({ user: null as { id: string; email: string } | null }))
vi.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ user: fixture.user, subscription: null, isLoading: false }) }))
vi.mock("@/libs/supabaseClient", () => ({ default: {} }))
vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/account" }))

afterEach(() => {
  cleanup()
  document.cookie = `${LAYOUT_COOKIE}=; Path=/; Max-Age=0`
  delete document.documentElement.dataset.layout
  localStorage.clear()
  fixture.user = null
  vi.unstubAllEnvs()
  const modal = useDbBackupModal.getState()
  if (modal.songExportOpen) modal.setSongExportOpen(false)
})

test("guest settings update the shared layout and restore the browser choice after mounting again", async () => {
  const user = userEvent.setup()
  const view = render(
    <LayoutPreferenceProvider initialPreset={readLayoutPreset()}>
      <Header><h1>Account settings</h1></Header>
      <AccountContent isOwner={false} />
    </LayoutPreferenceProvider>,
  )
  expect(screen.getByRole("link", { name: "Account settings" }).getAttribute("href")).toBe("/account")
  expect(screen.getByRole("button", { name: "16:9 Standard" }).getAttribute("aria-pressed")).toBe("true")
  await user.click(screen.getByRole("button", { name: "4:3 Stretched" }))
  expect(document.documentElement.dataset.layout).toBe("4:3")
  expect(document.cookie).toContain(`${LAYOUT_COOKIE}=4:3`)
  view.unmount()

  const saved = document.cookie.split(`${LAYOUT_COOKIE}=`)[1]
  render(<LayoutPreferenceProvider initialPreset={readLayoutPreset(saved)}><AccountContent isOwner={false} /></LayoutPreferenceProvider>)
  expect(screen.getByRole("button", { name: "4:3 Stretched" }).getAttribute("aria-pressed")).toBe("true")
  await user.click(screen.getByRole("button", { name: "16:9 Standard" }))
  expect(document.documentElement.dataset.layout).toBe("16:9")
  expect(readLayoutPreset("unknown")).toBe("16:9")
})

test("the playback switch explains which tab pauses and updates only the signed-in account's preference", async () => {
  fixture.user = { id: "listener", email: "listener@example.test" }
  vi.stubEnv("NEXT_PUBLIC_PUSHER_APP_KEY", "fixture")
  useExclusivePlaybackPreferenceStore.setState({ hasHydrated: true, enabledByUserId: { other: true } })
  render(<LayoutPreferenceProvider initialPreset="16:9"><AccountContent isOwner={false} /></LayoutPreferenceProvider>)

  const toggle = screen.getByRole("switch", { name: "Play in one tab at a time" })
  expect(toggle.getAttribute("aria-checked")).toBe("false")
  const description = document.getElementById(toggle.getAttribute("aria-describedby") ?? "")
  expect(description?.textContent).toMatch(/another tab.+playback here pauses/)
  await userEvent.click(toggle)
  expect(toggle.getAttribute("aria-checked")).toBe("true")
  expect(useExclusivePlaybackPreferenceStore.getState().enabledByUserId).toEqual({ other: true, listener: true })
})

test("the account download button opens the shared song export dialog", async () => {
  render(
    <LayoutPreferenceProvider initialPreset="16:9">
      <AccountContent isOwner={false} />
      <PlayableSongTransfer />
    </LayoutPreferenceProvider>,
  )

  await userEvent.click(screen.getByRole("button", { name: "Download available songs" }))

  expect(screen.getByRole("dialog", { name: "Download songs" })).toBeTruthy()
})
