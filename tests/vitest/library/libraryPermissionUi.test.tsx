import { afterEach, expect, test, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { LayoutPreferenceProvider } from "@/app/providers/LayoutPreferenceProvider"
import AccountContent from "@/app/(site)/account/components/AccountContent"
import MySongs from "@/app/(site)/my-songs/page"
import PlaylistsPage from "@/app/(site)/playlists/page"
import SuggestASongPage from "@/app/(site)/suggest-a-song/page"
import Sidebar from "@/components/Sidebar"
import AddToPlaylistModal from "@/components/AddToPlaylistModal"
import useAddToPlaylistModal from "@/hooks/useAddToPlaylistModal"
import { OwnerProvider } from "@/app/providers/OwnerProvider"

const fixture = vi.hoisted(() => ({ user: null as { id: string; is_anonymous?: boolean } | null, admin: false, readSongs: vi.fn(async () => []) }))
vi.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ user: fixture.user, subscription: null, isLoading: false }) }))
vi.mock("@/libs/getIsOwner", () => ({ getIsOwner: async () => fixture.admin }))
vi.mock("@/actions/getSongsByUserId", () => ({ default: fixture.readSongs }))
vi.mock("@/actions/playlists", () => ({ getPublicPlaylistsWithSongs: async () => ({ playlists: [], playlistSongsById: new Map() }), getUserPlaylists: async () => [], getUserSongPlaylists: async () => ({}) }))
vi.mock("@/components/Header", () => ({ default: ({ children }: { children: React.ReactNode }) => <header>{children}</header> }))
vi.mock("@/components/Library", () => ({ default: () => null }))
vi.mock("@/app/(site)/my-songs/components/MySongsContent", () => ({ default: () => null }))
vi.mock("@/components/Modal", () => ({ default: ({ children, isOpen }: { children: React.ReactNode; isOpen: boolean }) => isOpen ? <div>{children}</div> : null }))

vi.mock("next/navigation", () => ({
  usePathname: () => "/playlists",
  useRouter: () => ({}),
  redirect: (href: string) => { throw new Error(`Redirect ${href}`) },
}))

vi.mock("@/libs/supabaseClient", () => ({ default: { from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [{ id: "p1", slug: "existing", title: "Existing playlist", visibility: "private" }], error: null }) }) }) }) } }))

afterEach(() => {
  cleanup()
  useAddToPlaylistModal.getState().onClose()
  fixture.user = null
  fixture.admin = false
  fixture.readSongs.mockClear()
})

const testRoles = test.each(["guest", "anonymous", "listener", "admin"])

testRoles("settings, sidebar, playlists and /my-songs enforce %s access", async role => {
  fixture.user = role === "guest" ? null : { id: role, is_anonymous: role === "anonymous" }
  fixture.admin = role === "admin"
  const page = await PlaylistsPage()

  render(
    <LayoutPreferenceProvider initialPreset="16:9">
      <Sidebar songs={[]} isOwner={fixture.admin}>
        <AccountContent isOwner={fixture.admin} />
        {page}
      </Sidebar>
    </LayoutPreferenceProvider>,
  )

  expect(screen.getByRole("button", { name: "Download available songs" })).toBeTruthy()
  expect(Boolean(screen.queryByRole("button", { name: "Create playlist" }))).toBe(fixture.admin)
  expect(Boolean(screen.queryByRole("button", { name: "Upload song" }))).toBe(fixture.admin)
  expect(Boolean(screen.queryByRole("button", { name: "Backup & Restore" }))).toBe(fixture.admin)
  expect(Boolean(screen.queryByRole("link", { name: "My Songs" }))).toBe(fixture.admin)
  expect(Boolean(screen.queryByRole("link", { name: "Suggest a song" }))).toBe(role === "listener")
  const suggestionLinks = screen.queryAllByRole("link", { name: "Song Suggestions" })
  expect(suggestionLinks).toHaveLength(fixture.admin ? 2 : Number(role !== "listener"))
  for (const link of suggestionLinks) expect(link.getAttribute("href")).toBe("/song-suggestions")

  if (fixture.admin) {
    await expect(SuggestASongPage()).rejects.toThrow("Redirect /my-songs")
    render(await MySongs())
    expect(screen.getByRole("heading", { name: "My Songs" })).toBeTruthy()
    expect(fixture.readSongs).toHaveBeenCalledOnce()
  } else {
    await expect(MySongs()).rejects.toThrow("Redirect /")
    expect(fixture.readSongs).not.toHaveBeenCalled()
  }
})

test("a non-admin can still choose an existing playlist without a creation shortcut", async () => {
  fixture.user = { id: "listener" }
  useAddToPlaylistModal.setState({ isOpen: true })
  render(<OwnerProvider isOwner={false}><Sidebar songs={[]} isOwner={false}><div /></Sidebar><AddToPlaylistModal /></OwnerProvider>)
  expect(await screen.findByRole("button", { name: /Existing playlist/ })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Create new playlist" })).toBeNull()
})
