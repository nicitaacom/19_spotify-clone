import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import ts from "typescript"
import { isStorageObjectPath } from "../libs/storageObjectPath.ts"

const source = await readFile(new URL("../app/api/songs/[id]/play/route.ts", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText

async function play(user, canPlay) {
  let signed = 0
  let viewer
  class NextResponse extends Response {
    static json(body, options) { return new NextResponse(JSON.stringify(body), options) }
  }

  const dependencies = {
    "next/server": { NextResponse },
    "@/libs/supabaseServer": { createRouteHandlerClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) },
    "@/libs/commerceAdmin": { commerceAdmin: {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { song_path: "song.mp3" }, error: null }) }) }) }),
      storage: { from: () => ({ createSignedUrl: async () => {
        signed++;
        return { data: { signedUrl: "https://example.invalid/signed" } }
      } }) },
    } },
    "@/libs/getOwnerIds": { isOwnerId: () => false },
    "@/libs/playlistAccess": { getSongAccess: async (_ids, v) => {
      viewer = v;
      return new Map([["1", { can_play: canPlay && Boolean(v.id), login_required: !v.id }]])
    } },
    "@/libs/commerceHttp": { commerceError: error => { throw error } },
    "@/libs/storageObjectPath": { isStorageObjectPath },
  }

  const loadedModule = { exports: {} }
  const executeModule = new Function("require", "module", "exports", compiled)
  executeModule(name => dependencies[name], loadedModule, loadedModule.exports)
  const response = await loadedModule.exports.GET(new Request("https://example.invalid/api/songs/1/play"), { params: Promise.resolve({ id: "1" }) })
  return { response, signed, viewer }
}

test("audio URLs are issued only after checking the signed-in viewer", async () => {
  for (const user of [null, { id: "anonymous", is_anonymous: true }]) {
    const guest = await play(user, true)
    assert.equal(guest.response.status, 403)
    assert.equal(guest.viewer.id, null)
    assert.equal(guest.signed, 0)
    assert.match((await guest.response.json()).error, /sign in/i)
  }

  const listener = await play({ id: "listener" }, true)
  assert.equal(listener.response.status, 200)
  assert.equal(listener.viewer.id, "listener")
  assert.equal(listener.signed, 1)
  const unpaid = await play({ id: "listener" }, false)
  assert.equal(unpaid.response.status, 403)
  assert.equal(unpaid.signed, 0)
})
