import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import ts from "typescript"
import * as librarySchema from "../libs/librarySchema.ts"

const compiled = ts.transpileModule(await readFile(new URL("../libs/playlistAccess.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

const accessFlags = { is_paid: true, requires_login: true, login_restricted: true, login_required: false, can_play: true, unlock_slug: "owner-playlist" }

function setup(rpc) {
  const dependencies = {
    "server-only": {}, react: { cache: fn => fn }, "@/libs/commerceAdmin": { commerceAdmin: { rpc } },
    "@/libs/supabaseGatewayError": { isSupabaseGatewayUnauthorized: () => false },
    "@/libs/supabaseServer": { createServerComponentClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) },
    "@/libs/getOwnerIds": { getOwnerIds: () => ["site-owner"], isOwnerId: () => false },
    "@/libs/commerceRules": {}, "@/libs/lockedSongTitle": {},
    "@/libs/librarySchema": librarySchema,
  }

  const loaded = { exports: {} }
  const evaluateModule = new Function("require", "module", "exports", compiled)
  evaluateModule(name => dependencies[name], loaded, loaded.exports)
  return loaded.exports
}

test("access resolves through bounded batches and uses the server's configured admins", async () => {
  const calls = []
  const { getSongAccess } = setup(async (name, args) => {
    calls.push({ name, ...args })
    return { data: args.p_song_ids.map(id => ({ song_id: id, ...accessFlags })), error: null }
  })
  const ids = Array.from({ length: 401 }, (_, index) => String(index + 1))
  const result = await getSongAccess([...ids, ids[0]], { id: "buyer" })
  assert.equal(result.size, 401)
  assert.deepEqual(result.get("401"), accessFlags)
  assert.deepEqual(calls.map(call => call.p_song_ids.length), [200, 200, 1])
  assert.ok(calls.every(call => call.name === "resolve_song_access" && call.p_user_id === "buyer" && call.p_admin_ids[0] === "site-owner"))
})

test("playlist controls use the resolver's local flags and default to denied for a missing result", async () => {
  const { applyPlaylistSongAccess } = setup(async (_name, args) => {
    assert.equal(args.p_playlist_id, "playlist")
    assert.equal(args.p_user_id, null)
    return { data: [{ song_id: 1, ...accessFlags, can_play: false, login_required: true }], error: null }
  })
  const flags = await applyPlaylistSongAccess("playlist", [{ id: "1" }, { id: "2" }], { id: null })
  assert.equal(flags[0].can_play, false)
  assert.equal(flags[0].login_required, true)
  assert.equal(flags[1].can_play, false)
})

test("catalog rendering locks tracks when the library RPC is missing from the Supabase schema", async () => {
  const { withSongAccess } = setup(async () => ({ data: null, error: {
    code: "PGRST202", message: "Could not find the function public.resolve_song_access(p_admin_ids, p_playlist_id, p_song_ids, p_user_id) in the schema cache",
  } }))
  const [track] = await withSongAccess([{ id: "1", title: "Private", author: "Artist", song_path: "audio.mp3", image_path: "cover.png", tags: ["music"] }])

  assert.deepEqual(track, { id: "1", title: "Track unavailable", author: "", song_path: "", image_path: "", tags: [], can_play: false, access_unavailable: true, unlock_slug: null })
})

test("missing resolver rows and private tracks stay redacted in catalog results", async () => {
  const { withSongAccess } = setup(async () => ({ data: [{ song_id: 2, can_play: false, is_paid: false }], error: null }))
  const tracks = await withSongAccess([1, 2].map(id => ({ id, title: "Private", song_path: "audio.mp3", image_path: "cover.png" })))
  assert.ok(tracks.every(track => !track.can_play && !track.song_path && !track.image_path && track.title === "Track unavailable"))
})
