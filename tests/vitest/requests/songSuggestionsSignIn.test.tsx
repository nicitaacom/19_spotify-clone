import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import SongSuggestionsPage from "@/app/(site)/song-suggestions/page"
import { GET as completeOAuth } from "@/app/auth/callback/oauth/route"
import AuthPanel from "@/components/auth/AuthPanel"

const fixture = vi.hoisted(() => ({
  user: null as { id: string; is_anonymous?: boolean } | null,
  list: vi.fn(async () => ({ items: [], quotasByUser: {}, total: 0 })),
  cleanup: vi.fn(async () => {}),
  refresh: vi.fn(),
  password: vi.fn(),
  oauth: vi.fn(),
  exchange: vi.fn(),
  upsert: vi.fn(),
}))

vi.mock("@/libs/supabaseServer", () => ({
  createServerComponentClient: async () => ({ auth: { getUser: async () => ({ data: { user: fixture.user } }) } }),
  createRouteHandlerClient: async () => ({ auth: { exchangeCodeForSession: fixture.exchange } }),
}))

vi.mock("@/app/auth/callback/functions/upsertSpotifyUserFn", () => ({ upsertSpotifyUserFn: fixture.upsert }))

vi.mock("@/libs/supabaseClient", () => ({ default: { auth: {
  signInWithPassword: fixture.password,
  signInWithOAuth: fixture.oauth,
} } }))

vi.mock("@/libs/songRequestMedia", () => ({ cleanupSongRequestMedia: fixture.cleanup }))
vi.mock("@/libs/songRequests", () => ({ listSongRequests: fixture.list }))
vi.mock("@/components/Header", () => ({ default: ({ children }: { children: React.ReactNode }) => <header>{children}</header> }))
vi.mock("@/components/auth/OrganicCanvasBackground", () => ({ OrganicCanvasBackground: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock("@/components/auth/AuthVisualPanel", () => ({ AuthVisualPanel: () => null }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: fixture.refresh }),
  redirect: (href: string) => { throw new Error(`Redirect ${href}`) },
}))

beforeEach(() => {
  vi.stubEnv("OWNER_IDS_ARR", "admin")
  fixture.user = null
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  window.history.replaceState(null, "", "/")
})

const renderPage = async (params: { auth_error?: string; status?: string } = {}) =>
  render(await SongSuggestionsPage({ searchParams: Promise.resolve(params) }))

const guests = test.each([null, { id: "admin", is_anonymous: true }])

guests("shows inline sign-in without loading private suggestions for %j", async account => {
  fixture.user = account
  await renderPage({ status: "approved" })
  expect(screen.getByText("This feature is for logged in users")).toBeTruthy()
  expect(screen.getByRole("textbox", { name: "Email" })).toBeTruthy()
  expect(screen.getByLabelText("Password", { exact: true })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Continue with Google" })).toBeTruthy()
  expect(screen.queryByRole("navigation", { name: "Suggestion status" })).toBeNull()
  expect(fixture.list).not.toHaveBeenCalled()
  expect(fixture.cleanup).not.toHaveBeenCalled()
})

test("authenticated listeners go to submission and admins see the review queue", async () => {
  fixture.user = { id: "listener" }
  await expect(SongSuggestionsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("Redirect /suggest-a-song")
  expect(fixture.list).not.toHaveBeenCalled()
  fixture.user = { id: "admin" }
  await renderPage({ status: "rejected" })
  expect(screen.getByRole("link", { name: "Rejected" }).getAttribute("aria-current")).toBe("page")
  expect(screen.queryByLabelText("Password", { exact: true })).toBeNull()
  expect(fixture.list).toHaveBeenCalledExactlyOnceWith("rejected", 1)
  expect(fixture.cleanup).toHaveBeenCalledOnce()
})

test("the inline form signs in with credentials and refreshes the feature", async () => {
  fixture.password.mockResolvedValueOnce({ error: null })
  const sync = vi.fn().mockResolvedValueOnce(new Response(null, { status: 200 }))
  vi.stubGlobal("fetch", sync)
  await renderPage()
  const user = userEvent.setup()

  await user.type(screen.getByRole("textbox", { name: "Email" }), "listener@example.test")
  await user.type(screen.getByLabelText("Password", { exact: true }), "FixturePassword123!")
  await user.click(screen.getByRole("button", { name: "Continue with credentials" }))

  expect(fixture.password).toHaveBeenCalledExactlyOnceWith({ email: "listener@example.test", password: "FixturePassword123!" })
  expect(sync).toHaveBeenCalledExactlyOnceWith("/api/auth/sync-user", expect.objectContaining({ method: "POST", body: '{"provider":"credentials"}' }))
  expect(fixture.refresh).toHaveBeenCalledOnce()
})

test("OAuth on the page returns to Song Suggestions and displays a callback error inline", async () => {
  window.history.replaceState(null, "", "/song-suggestions?status=pending&auth_error=Sign-in+canceled")
  fixture.oauth.mockResolvedValueOnce({ error: null })
  await renderPage({ auth_error: "Sign-in canceled" })
  expect(screen.getByRole("alert").textContent).toBe("Sign-in canceled")
  expect(window.location.search).toBe("?status=pending")

  const user = userEvent.setup()
  await user.click(screen.getByRole("button", { name: "Continue with GitHub" }))

  expect(fixture.oauth).toHaveBeenCalledExactlyOnceWith({
    provider: "github",
    options: { redirectTo: `${window.location.origin}/auth/callback/oauth?provider=github&next=%2Fsong-suggestions` },
  })
})

test("the embedded and modal forms keep their own email and mode", async () => {
  render(<><section aria-label="Page"><AuthPanel /></section><section aria-label="Modal"><AuthPanel onClose={vi.fn()} /></section></>)
  const user = userEvent.setup()
  const page = within(screen.getByRole("region", { name: "Page" }))
  const modal = within(screen.getByRole("region", { name: "Modal" }))

  await user.type(page.getByRole("textbox", { name: "Email" }), "inline@example.test")
  await user.click(modal.getByRole("button", { name: "Recover password" }))
  expect(modal.getByRole("heading", { name: "Recover your password" })).toBeTruthy()
  expect((modal.getByRole("textbox", { name: "Email" }) as HTMLInputElement).value).toBe("")
  expect(page.getByRole("heading", { name: "Log in to your account" })).toBeTruthy()
  expect((page.getByRole("textbox", { name: "Email" }) as HTMLInputElement).value).toBe("inline@example.test")
})

test("the OAuth callback uses the public origin and accepts the Song Suggestions destination", async () => {
  fixture.exchange.mockResolvedValueOnce({ data: { user: { id: "admin" } }, error: null })
  fixture.upsert.mockResolvedValueOnce(true)
  const callback = new Request("http://localhost:3019/auth/callback/oauth?code=fixture&provider=github&next=%2Fsong-suggestions", {
    headers: { "x-forwarded-host": "music.example.test", "x-forwarded-proto": "https" },
  })
  const response = await completeOAuth(callback)
  expect(response.headers.get("location")).toBe("https://music.example.test/song-suggestions")
  expect(fixture.upsert).toHaveBeenCalledExactlyOnceWith({ id: "admin" }, "github")

  const external = await completeOAuth(new Request("https://music.example.test/auth/callback/oauth?error=denied&next=//example.test"))
  expect(external.headers.get("location")).toBe("https://music.example.test/?auth_error=denied")
})
