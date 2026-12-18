import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import ts from "typescript"

const source = await readFile(new URL("../actions/getRankedPlaylistsAction.ts", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText

test("ranks playlists using the memberships already loaded for their summaries", async () => {
  let loads = 0
  const playlistSongsById = new Map([
    ["p1", [{ song_id: "1" }, { song_id: "2" }]],
    ["p2", [{ song_id: "2" }]],
  ])
  const tables = { song_plays: [{ song_id: 1 }, { song_id: 2 }], "19_liked_songs": [{ song_id: 1 }] }

  const dependencies = {
    "./playlists": { getPublicPlaylistsWithSongs: async () => {
      loads++;
      return { playlists: [{ id: "p1" }, { id: "p2" }], playlistSongsById }
    } },
    "@/libs/supabaseServer": { createServerComponentClient: async () => ({ from: table => ({ select: () => ({ in: async () => ({ data: tables[table], error: null }) }) }) }) },
  }

  const loaded = { exports: {} }
  const executeModule = new Function("require", "module", "exports", compiled)

  executeModule(name => {
    assert.ok(name in dependencies, name);
    return dependencies[name]
  }, loaded, loaded.exports)

  const result = await loaded.exports.default()
  assert.equal(loads, 1)
  assert.deepEqual(result.map(playlist => [playlist.id, playlist.score]), [["p1", 3], ["p2", 1]])
})
