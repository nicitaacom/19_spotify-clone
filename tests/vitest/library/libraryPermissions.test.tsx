import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { GET as readSongRequestReview, PATCH as reviewSongRequest } from "@/app/api/admin/song-requests/[id]/route"
import { GET as exportRows, POST as importRows } from "@/app/api/backup/rows/route"
import { GET as exportFiles, POST as importFiles } from "@/app/api/backup/files/route"
import { GET as exportSongs, POST as signSongs } from "@/app/api/backup/songs/route"
import { GET as siteBackupStatus, POST as startSiteBackup } from "@/app/api/backup/site/[[...parts]]/route"
import { POST as createPlaylist } from "@/app/api/playlists/manage/route"
import { POST as uploadSong } from "@/app/api/songs/route"
import { GET as readSongRequestForm, POST as startSongRequest } from "@/app/api/song-requests/route"
import { DELETE as discardSongRequest, POST as submitSongRequest } from "@/app/api/song-requests/[id]/route"
import { DELETE as deletePlaylist } from "@/app/api/playlists/[id]/route"
import { cleanupSongRequestMedia } from "@/libs/songRequestMedia"

const fixture = vi.hoisted(() => ({
  user: null as { id: string; is_anonymous?: boolean } | null,
  rpc: vi.fn(),
  from: vi.fn(),
  signedDownloads: vi.fn(),
  signedUpload: vi.fn(),
  removeMedia: vi.fn(),
}))

vi.mock("@/libs/supabaseServer", () => {
  const create = async () => ({ auth: { getUser: async () => ({ data: { user: fixture.user } }) } })
  return { createRouteHandlerClient: create, createServerComponentClient: create }
})

vi.mock("@/libs/commerceAdmin", () => ({ commerceAdmin: {
  rpc: fixture.rpc, from: fixture.from,
  storage: { from: (bucket: string) => ({
    createSignedUrls: fixture.signedDownloads, createSignedUploadUrl: fixture.signedUpload,
    remove: (paths: string[]) => fixture.removeMedia(bucket, paths),
  }) },
} }))

vi.mock("@/libs/supabaseAdmin", () => ({ supabaseAdmin: { from: fixture.from } }))

const playlist = { title: "New Playlist", visibility: "public", price_cents: 400, youtube_url: "https://www.youtube.com/playlist?list=fixture" }
const foreignId = "10000000-0000-0000-0000-000000000002"

function post(path: string, body: unknown) {
  return new Request(`https://music.example.test${path}`, { method: "POST", body: JSON.stringify(body) })
}

function rejectSongRequest() {
  const request = new Request(`https://music.example.test/api/admin/song-requests/${foreignId}`, {
    method: "PATCH", body: JSON.stringify({ action: "reject" }),
  })
  return reviewSongRequest(request, { params: Promise.resolve({ id: foreignId }) })
}

beforeEach(() => {
  vi.stubEnv("OWNER_IDS_ARR", "admin")
  fixture.user = null
  vi.resetAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const testDeniedRoles = test.each([
  {
    user: null,
    status: 401
  },
  {
    user: { id: "listener" },
    status: 403
  },
  {
    user: { id: "admin", is_anonymous: true },
    status: 401
  },
])

testDeniedRoles("rejects private backup, creation, restore, song upload and song review with $status before service calls", async ({ user, status }) => {
  fixture.user = user
  const requests = await Promise.all([
    createPlaylist(post("/api/playlists/manage", playlist)),
    uploadSong(post("/api/songs", null)),
    exportRows(),
    exportFiles(),
    importRows(post("/api/backup/rows", { table: "19_liked_songs", rows: [{ song_id: 1 }] })),
    importFiles(post("/api/backup/files", { files: [{ bucket: "songs", path: "one.mp3" }] })),
    readSongRequestReview(new Request(`https://music.example.test/api/admin/song-requests/${foreignId}`), { params: Promise.resolve({ id: foreignId }) }),
    rejectSongRequest(),
  ])
  for (const response of requests) expect(response.status).toBe(status)
  expect(fixture.rpc).not.toHaveBeenCalled()
  expect(fixture.from).not.toHaveBeenCalled()
  expect(fixture.signedUpload).not.toHaveBeenCalled()
  expect(fixture.signedDownloads).not.toHaveBeenCalled()
  expect(fixture.removeMedia).not.toHaveBeenCalled()
})

function mockRejectedSongRequest() {
  fixture.user = { id: "admin" }
  const row = { id: foreignId, audio_path: "request/audio.mp3", cover_path: "request/cover.png", media_deleted_at: null }
  const quota = { user_id: "listener", remaining: 3, resets_at: "2027-01-01", last_reset_at: null }

  fixture.rpc.mockResolvedValue({ data: [], error: null }).mockReturnValueOnce({
    single: vi.fn().mockResolvedValue({ data: quota, error: null }),
  })

  const read = { eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }) }
  const deletion = { eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { id: row.id }, error: null }) }
  fixture.from.mockReturnValue({ select: () => read, delete: () => deletion })
  return { row, quota, deletion }
}

test("admin rejection deletes both staged files before deleting the rejected request row", async () => {
  const { row, quota, deletion } = mockRejectedSongRequest()
  fixture.removeMedia.mockResolvedValue({ error: null })

  const response = await rejectSongRequest()
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ status: "rejected", quota })

  expect(fixture.rpc).toHaveBeenNthCalledWith(1, "review_song_request", {
    p_id: row.id, p_reviewer: "admin", p_approve: false,
  })

  expect(fixture.removeMedia).toHaveBeenNthCalledWith(1, "song-request-audio", [row.audio_path])
  expect(fixture.removeMedia).toHaveBeenNthCalledWith(2, "song-request-covers", [row.cover_path])
  expect(deletion.eq).toHaveBeenNthCalledWith(1, "id", row.id)
  expect(deletion.eq).toHaveBeenNthCalledWith(2, "status", "rejected")
  expect(deletion.maybeSingle.mock.invocationCallOrder[0]).toBeGreaterThan(fixture.removeMedia.mock.invocationCallOrder[1])
})

test("failed storage cleanup keeps the rejected row available for a later retry", async () => {
  const { row, deletion } = mockRejectedSongRequest()

  fixture.removeMedia.mockResolvedValueOnce({ error: null })
    .mockResolvedValueOnce({ error: new Error("Cover deletion failed") })
    .mockResolvedValue({ error: null })

  expect((await rejectSongRequest()).status).toBe(500)
  expect(deletion.maybeSingle).not.toHaveBeenCalled()

  fixture.rpc.mockResolvedValueOnce({ data: [row], error: null })
  await cleanupSongRequestMedia()
  expect(fixture.removeMedia).toHaveBeenCalledTimes(4)
  expect(deletion.maybeSingle).toHaveBeenCalledOnce()
})

test("admins upload directly and the song suggestion endpoints reject admin accounts", async () => {
  fixture.user = { id: "admin" }
  const draft = { params: Promise.resolve({ id: foreignId }) }
  const request = post("/api/song-requests", {})
  const responses = await Promise.all([readSongRequestForm(), startSongRequest(request), submitSongRequest(request, draft), discardSongRequest(request, draft)])
  for (const response of responses) expect(response.status).toBe(403)
  expect(fixture.rpc).not.toHaveBeenCalled()
  expect(fixture.from).not.toHaveBeenCalled()
})

test("admin playlist creation uses the verified account and retries the slug on collision", async () => {
  fixture.user = { id: "admin" }

  fixture.rpc.mockResolvedValueOnce({ error: { code: "23505", message: "slug already exists" } })
    .mockResolvedValueOnce({ data: "created-id", error: null })

  const response = await createPlaylist(post("/api/playlists/manage", { ...playlist, user_id: "listener", slug: "ignored" }))

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ id: "created-id", slug: "new-playlist-2" })
  expect(fixture.rpc).toHaveBeenNthCalledWith(1, "create_library_playlist", expect.objectContaining({ p_user_id: "admin", p_slug: "new-playlist" }))
  expect(fixture.rpc).toHaveBeenNthCalledWith(2, "create_library_playlist", expect.objectContaining({ p_user_id: "admin", p_slug: "new-playlist-2" }))
})

test("a missing library migration returns 503 before any export signing or playlist write is attempted", async () => {
  fixture.user = { id: "admin" }

  fixture.rpc.mockImplementation(async (name: string) => ({ data: null, error: {
    code: "PGRST202", message: `Could not find the function public.${name} in the schema cache`,
  } }))

  const results = await Promise.all([
    exportSongs(new Request("https://music.example.test/api/backup/songs")),
    createPlaylist(post("/api/playlists/manage", playlist)),
    importRows(post("/api/backup/rows", { table: "19_songs", rows: [{ id: 1 }] })),
  ])

  for (const response of results) {
    expect(response.status).toBe(503)
    expect((await response.json()).error).toMatch(/library database update/i)
  }

  expect(fixture.signedDownloads).not.toHaveBeenCalled()
  expect(fixture.from).not.toHaveBeenCalled()
})

test("admin row restore rejects malformed input and keeps archived fields inside their allowlist", async () => {
  fixture.user = { id: "admin" }
  const invalid = await importRows(post("/api/backup/rows", { table: "19_songs", rows: [{ id: 4, song_path: null }, null] }))
  expect(invalid.status).toBe(400)
  expect(fixture.rpc).not.toHaveBeenCalled()

  fixture.rpc.mockResolvedValueOnce({ data: 1, error: null })
  const restored = await importRows(post("/api/backup/rows", { table: "19_songs", rows: [{ id: 4, title: "Imported", user_id: foreignId, ignored: true }] }))

  expect(fixture.rpc).toHaveBeenCalledWith("restore_library_owner_rows", {
    p_user_id: "admin", p_table: "19_songs", p_rows: [{ id: 4, title: "Imported", user_id: "admin" }],
  })

  expect(await restored.json()).toEqual({ rows: 1, skipped: 0 })
})

test("admin file restore signs only eligible paths returned by the ownership check", async () => {
  fixture.user = { id: "admin" }
  fixture.rpc.mockResolvedValueOnce({ data: ["archive/owned.mp3"], error: null })
  fixture.signedUpload.mockResolvedValueOnce({ data: { signedUrl: "https://storage.example.test/owned-upload" }, error: null })
  const response = await importFiles(post("/api/backup/files", { files: [
    {
      bucket: "songs",
      path: "archive/owned.mp3"
    }, {
      bucket: "songs",
      path: "archive/foreign.mp3"
    }, {
      bucket: "other",
      path: "file.mp3"
    },
  ] }))
  expect(fixture.signedUpload).toHaveBeenCalledExactlyOnceWith("archive/owned.mp3", { upsert: true })
  const body = await response.json()
  expect(body.results.map((file: { skipped?: boolean }) => file.skipped ?? false)).toEqual([false, true, true])
})

test("admin backup export keeps other accounts out of table rows and file manifests", async () => {
  fixture.user = { id: "admin" }
  const ownedId = "10000000-0000-0000-0000-000000000001"

  const rows: Record<string, Record<string, unknown>[]> = {
    "19_playlists": [
      {
        id: ownedId,
        user_id: "admin",
        cover_image_path: "own/cover.png"
      },
      {
        id: foreignId,
        user_id: "other",
        cover_image_path: "foreign/cover.png"
      },
    ],
    "19_songs": [
      {
        id: 1,
        user_id: "admin",
        song_path: "own/song.mp3"
      },
      {
        id: 2,
        user_id: "other",
        song_path: "foreign/song.mp3"
      },
    ],
    "19_song_access": [
      {
        playlist_id: ownedId,
        song_id: 1,
        is_paid: true,
        requires_login: true
      },
      {
        playlist_id: foreignId,
        song_id: 2,
        is_paid: true,
        requires_login: true
      },
    ],
  }

  fixture.from.mockImplementation((table: string) => {
    let page = rows[table] ?? []

    const query = {
      select: () => query,
      eq(column: string, value: unknown) {
        page = page.filter(row => row[column] === value)
        return query
      },
      in(column: string, values: unknown[]) {
        page = page.filter(row => values.includes(row[column]))
        return query
      },
      order: () => query,
      range: async () => ({ data: page, error: null }),
    }

    return query
  })

  fixture.rpc.mockImplementation(async (_fn, args: { p_paths: string[] }) => ({ data: args.p_paths, error: null }))
  fixture.signedDownloads.mockImplementation(async (paths: string[]) => ({ data: paths.map(path => ({ path, signedUrl: `https://storage.example.test/${path}` })), error: null }))

  const result = await (await exportRows()).json()
  expect(result.tables["19_songs"]).toEqual([rows["19_songs"][0]])
  expect(result.tables["19_song_access"]).toEqual([rows["19_song_access"][0]])
  const { files } = await (await exportFiles()).json()
  expect(files.map((file: { path: string }) => file.path)).toEqual(["own/song.mp3", "own/cover.png"])
})

const testExportRoles = test.each([
  {
    user: null,
    viewer: null,
    ids: [1]
  },
  {
    user: { id: "admin", is_anonymous: true },
    viewer: null,
    ids: [1]
  },
  {
    user: { id: "listener" },
    viewer: "listener",
    ids: [1, 2, 6]
  },
  {
    user: { id: "buyer" },
    viewer: "buyer",
    ids: [1, 2, 3, 6]
  },
  {
    user: { id: "admin" },
    viewer: "admin",
    ids: [1, 2, 3, 4, 5, 6]
  },
])

testExportRoles("song export lists and signs only eligible files for $viewer", async ({ user, viewer, ids }) => {
  fixture.user = user
  const candidates = ["free.mp3", "login.m4a", "purchased.mp3", "private.mp3", "other-paid.mp3", "shared.mp3"]
    .map((song_path, index) => ({ id: index + 1, title: "Fixture", song_path }))

  const access = [
    {
      song_id: 1,
      can_play: true,
      is_paid: false,
      login_restricted: false
    },
    {
      song_id: 2,
      can_play: viewer !== null,
      is_paid: false,
      login_restricted: true
    },
    {
      song_id: 3,
      can_play: viewer === "buyer" || viewer === "admin",
      is_paid: true,
      login_restricted: true
    },
    {
      song_id: 4,
      can_play: viewer === "admin",
      is_paid: false,
      login_restricted: false
    },
    {
      song_id: 5,
      can_play: viewer === "admin",
      is_paid: true,
      login_restricted: false
    },
    {
      song_id: 6,
      can_play: true,
      is_paid: true,
      login_restricted: false
    },
  ]

  const page = candidates.filter(song => access.some(flags => flags.song_id === song.id && flags.can_play))
  const paths = ids.map(id => candidates[id - 1].song_path)

  fixture.rpc.mockImplementation(async (name, args) => ({
    data: name === "list_playable_song_files" ? page : access.filter(flags => args.p_song_ids.includes(flags.song_id)),
    error: null,
  }))

  const query = {
    select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [], error: null }),
  }

  fixture.from.mockImplementation(table => table === "19_playlist_songs" ? query : {
    select: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValue({ data: candidates, error: null }),
  })

  fixture.signedDownloads.mockImplementation(async (paths: string[]) => ({
    data: paths.map(path => ({ path, signedUrl: `https://storage.example.test/${path}` })), error: null,
  }))

  const url = "https://music.example.test/api/backup/songs"
  const inventory = await exportSongs(new Request(`${url}?inventory=1`))
  const response = await exportSongs(new Request(url))
  const signed = await signSongs(post("/api/backup/songs", { ids: candidates.map(song => song.id) }))

  expect(inventory.headers.get("Cache-Control")).toBe("private, no-store")
  expect(response.headers.get("Cache-Control")).toBe("private, no-store")
  expect(signed.headers.get("Cache-Control")).toBe("private, no-store")
  expect(fixture.rpc).toHaveBeenNthCalledWith(1, "list_playable_song_files", { p_after: 0, p_user_id: viewer, p_admin_ids: ["admin"] })

  expect(fixture.rpc).toHaveBeenNthCalledWith(2, "resolve_song_access", {
    p_song_ids: page.map(song => song.id), p_user_id: viewer, p_admin_ids: ["admin"], p_playlist_id: null,
  })

  expect(fixture.rpc).toHaveBeenLastCalledWith("resolve_song_access", {
    p_song_ids: candidates.map(song => song.id), p_user_id: viewer, p_admin_ids: ["admin"], p_playlist_id: null,
  })

  expect(fixture.from.mock.calls).toEqual([["19_playlist_songs"], ["19_songs"]])
  expect(fixture.signedDownloads.mock.calls).toEqual([[paths, 900], [paths, 900]])
  expect((await inventory.json()).files.map((file: { id: number }) => file.id)).toEqual(ids)
  expect((await signed.json()).files.map((file: { id: number }) => file.id)).toEqual(ids)
  const body = await response.json()
  expect(body.files.map((file: { url: string }) => new URL(file.url).pathname.slice(1))).toEqual(paths)
  expect(body.skipped).toBe(0)
  expect(body.nextAfter).toBe(candidates.length)
})

test("song export continues past a page whose songs lost playback access", async () => {
  fixture.user = { id: "buyer" }

  fixture.rpc.mockResolvedValueOnce({ data: [{ id: 8, title: "Other playlist track", song_path: "paid.mp3" }], error: null })
    .mockResolvedValueOnce({ data: [{ song_id: 8, can_play: false, is_paid: true }], error: null })

  const response = await exportSongs(new Request("https://music.example.test/api/backup/songs?after=7"))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ files: [], skipped: 0, nextAfter: 8 })
  expect(fixture.signedDownloads).not.toHaveBeenCalled()
})

test("guest inventory uses playlist track numbers and hides unlisted and private playlist names", async () => {
  fixture.rpc.mockResolvedValueOnce({ data: [
    {
      id: 1,
      title: "A track",
      song_path: "a.mp3"
    },
    {
      id: 2,
      title: "B track",
      song_path: "b.m4a"
    },
    {
      id: 3,
      title: "C track",
      song_path: "c.m4a"
    },
  ], error: null }).mockResolvedValueOnce({ data: [1, 2, 3].map(song_id => ({ song_id, can_play: true, is_paid: false, login_restricted: false })), error: null })

  const firstPlaylist = { id: "mix-a", slug: "public-mix", visibility: "public", user_id: "admin" }
  const secondPlaylist = { id: "mix-b", slug: "another-mix", visibility: "public", user_id: "admin" }

  const rows = [
    { playlist: firstPlaylist },
    { playlist: { id: "private", slug: "private-name", visibility: "private", user_id: "admin" } },
    { playlist: { id: "unlisted", slug: "unlisted-name", visibility: "unlisted", user_id: "admin" } },
    { playlist: firstPlaylist },
    { playlist: secondPlaylist },
  ]

  const query = {
    select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValueOnce({ data: rows, error: null }).mockResolvedValueOnce({ data: [
      {
        playlist_id: firstPlaylist.id,
        song_id: 3
      },
      ...Array.from({ length: 199 }, (_, index) => ({ playlist_id: firstPlaylist.id, song_id: 100 + index })),
    ], error: null }).mockResolvedValueOnce({ data: [
      {
        playlist_id: firstPlaylist.id,
        song_id: 1
      },
      {
        playlist_id: secondPlaylist.id,
        song_id: 3
      },
    ], error: null }),
  }

  fixture.from.mockReturnValue(query)
  const response = await exportSongs(new Request("https://music.example.test/api/backup/songs?inventory=1"))

  expect(await response.json()).toEqual({ nextAfter: 3, files: [
    {
      id: 1,
      names: ["Songs/public-mix/201-a-track.mp3"]
    },
    {
      id: 2,
      names: ["Songs/Other Songs/2-b-track.m4a"]
    },
    {
      id: 3,
      names: ["Songs/public-mix/001-c-track.m4a", "Songs/another-mix/01-c-track.m4a"]
    },
  ] })

  expect(query.in).toHaveBeenNthCalledWith(2, "playlist_id", [firstPlaylist.id, secondPlaylist.id])
  expect(query.order.mock.calls.slice(2, 5)).toEqual([["playlist_id"], ["position"], ["song_id"]])
  expect(query.range).toHaveBeenLastCalledWith(200, 399)
  expect(fixture.signedDownloads).not.toHaveBeenCalled()
})

test("a buyer's paid tracks keep their positions in a purchased unlisted playlist", async () => {
  fixture.user = { id: "buyer" }
  const purchased = { id: "purchased", slug: "purchased-mix", visibility: "unlisted", user_id: "admin" }
  const refunded = { id: "refunded", slug: "refunded-mix", visibility: "unlisted", user_id: "admin" }
  const privatePlaylist = { id: "private", slug: "private-mix", visibility: "private", user_id: "admin" }

  fixture.rpc.mockResolvedValueOnce({ data: [
    {
      id: 2,
      title: "First file",
      song_path: "first.mp3"
    },
    {
      id: 3,
      title: "Second file",
      song_path: "second.mp3"
    },
  ], error: null }).mockResolvedValueOnce({
    data: [2, 3].map(song_id => ({ song_id, can_play: true, is_paid: true, login_restricted: true })), error: null,
  })

  const memberships = {
    select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValueOnce({
      data: [purchased, refunded, privatePlaylist].map(playlist => ({ playlist })), error: null,
    }).mockResolvedValueOnce({
      data: [3, 1, 2].map(song_id => ({ playlist_id: purchased.id, song_id })), error: null,
    }),
  }

  const orders = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
  }

  orders.eq.mockReturnValueOnce(orders).mockResolvedValueOnce({
    data: [{ playlist_id: purchased.id }, { playlist_id: privatePlaylist.id }], error: null,
  })

  fixture.from.mockImplementation(table => table === "19_playlist_orders" ? orders : memberships)

  const response = await exportSongs(new Request("https://music.example.test/api/backup/songs?inventory=1"))

  expect(await response.json()).toEqual({ nextAfter: 3, files: [
    {
      id: 2,
      names: ["Songs/purchased-mix/03-first-file.mp3"]
    },
    {
      id: 3,
      names: ["Songs/purchased-mix/01-second-file.mp3"]
    },
  ] })

  expect(orders.eq.mock.calls).toEqual([["user_id", "buyer"], ["status", "paid"]])
  expect(memberships.in).toHaveBeenLastCalledWith("playlist_id", [purchased.id])
})

test("the signing endpoint rechecks access after the guest inventory was prepared", async () => {
  const songs = [{ id: 1, title: "Free", song_path: "free.mp3" }, { id: 2, title: "Restricted", song_path: "restricted.mp3" }]
  fixture.from.mockReturnValue({ select: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValue({ data: songs, error: null }) })

  fixture.rpc.mockResolvedValueOnce({ data: [
    {
      song_id: 1,
      can_play: true,
      is_paid: false,
      login_restricted: false
    }, {
      song_id: 2,
      can_play: false,
      is_paid: true,
      login_restricted: true
    },
  ], error: null })

  fixture.signedDownloads.mockResolvedValueOnce({ data: [{ path: "free.mp3", signedUrl: "https://storage.example.test/free.mp3" }], error: null })
  const response = await signSongs(post("/api/backup/songs", { ids: [1, 2] }))
  expect(await response.json()).toEqual({ files: [{ id: 1, url: "https://storage.example.test/free.mp3" }] })
  expect(fixture.signedDownloads).toHaveBeenCalledExactlyOnceWith(["free.mp3"], 900)
})

test("only same-origin verified site owners can start full backups", async () => {
  const fetchWorker = vi.fn(async () => new Response("{}", { status: 201 }))
  vi.stubGlobal("fetch", fetchWorker)
  vi.stubEnv("SITE_BACKUP_WORKER_URL", "http://worker.invalid")
  vi.stubEnv("SITE_BACKUP_WORKER_TOKEN", "test-token")

  const start = (origin: string, host = "music.example.test") => startSiteBackup(new Request("https://music.example.test/api/backup/site", {
    method: "POST", headers: { Host: host, Origin: origin }, body: JSON.stringify({ kind: "export" }),
  }), { params: Promise.resolve({}) })

  expect((await start("https://music.example.test")).status).toBe(401)
  fixture.user = { id: "listener" }
  expect((await start("https://music.example.test")).status).toBe(403)
  fixture.user = { id: "admin" }
  expect((await start("https://other.example.test")).status).toBe(403)
  expect(fetchWorker).not.toHaveBeenCalled()
  expect((await start("https://music.example.test")).status).toBe(201)
  expect(fetchWorker).toHaveBeenCalledOnce()
  vi.stubEnv("NEXT_PUBLIC_PRODUCTION_URL", "https://music.example.test/")
  expect((await start("https://music.example.test", "0.0.0.0:3000")).status).toBe(201)
})

test("the scoped job token reaches status during auth downtime and cannot retrieve archives", async () => {
  const fetchWorker = vi.fn(async () => new Response("{}"))
  vi.stubGlobal("fetch", fetchWorker)
  vi.stubEnv("SITE_BACKUP_WORKER_URL", "http://worker.invalid")
  vi.stubEnv("SITE_BACKUP_WORKER_TOKEN", "test-token")
  const headers = { "X-Backup-Status-Token": "a".repeat(43) }
  const url = `https://music.example.test/api/backup/site/${foreignId}`
  const status = await siteBackupStatus(new Request(url, { headers }), { params: Promise.resolve({ parts: [foreignId] }) })
  expect(status.status).toBe(200)
  const download = await siteBackupStatus(new Request(`${url}/download`, { headers }), { params: Promise.resolve({ parts: [foreignId, "download"] }) })
  expect(download.status).toBe(401)
  expect(fetchWorker).toHaveBeenCalledOnce()
})

function deletePlaylistRequest(id = foreignId) {
  const request = new Request(`https://music.example.test/api/playlists/${id}`, { method: "DELETE" })
  return deletePlaylist(request, { params: Promise.resolve({ id }) })
}

const unauthenticatedPlaylistDeletion = test.each([null, { id: "admin", is_anonymous: true }])

unauthenticatedPlaylistDeletion("unauthenticated playlist deletion does not access the database", async user => {
  fixture.user = user
  expect((await deletePlaylistRequest()).status).toBe(401)
  expect(fixture.from).not.toHaveBeenCalled()
})

const playlistDeleteRoles = test.each([
  {
    userId: "admin",
    playlistOwner: "other",
    status: 200
  },
  {
    userId: "listener",
    playlistOwner: "listener",
    status: 200
  },
  {
    userId: "listener",
    playlistOwner: "other",
    status: 404
  },
])

playlistDeleteRoles("playlist deletion by $userId of a playlist owned by $playlistOwner returns $status", async ({ userId, playlistOwner, status }) => {
  fixture.user = { id: userId }
  const filters = new Map<string, string>()

  const deletion = {
    eq: vi.fn(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(async () => {
      const ownerFilter = filters.get("user_id")
      const matches = ownerFilter === undefined || ownerFilter === playlistOwner
      return { data: matches ? { id: foreignId } : null, error: null }
    }),
  }

  deletion.eq.mockImplementation((column: string, value: string) => {
    filters.set(column, value)
    return deletion
  })

  const remove = vi.fn(() => deletion)
  fixture.from.mockReturnValue({ delete: remove })

  const response = await deletePlaylistRequest()
  expect(response.status).toBe(status)
  expect(fixture.from).toHaveBeenCalledExactlyOnceWith("19_playlists")
  expect(filters.get("id")).toBe(foreignId)
  expect(filters.get("user_id")).toBe(userId === "admin" ? undefined : userId)
  expect(deletion.select).toHaveBeenCalledExactlyOnceWith("id")
})

test("playlist order history prevents deletion by admins", async () => {
  fixture.user = { id: "admin" }

  const deletion = {
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: null, error: { code: "23503", message: 'update or delete violates foreign key constraint "19_playlist_orders_playlist_id_fkey"' },
    }),
  }

  fixture.from.mockReturnValue({ delete: () => deletion })

  const response = await deletePlaylistRequest()
  expect(response.status).toBe(409)
  expect((await response.json()).error).toMatch(/order history/)
})
