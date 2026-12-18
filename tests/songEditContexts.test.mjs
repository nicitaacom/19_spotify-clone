import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import ts from "typescript"

const source = await readFile(new URL("../actions/songEditContexts.ts", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText

test("prepares all playlist memberships permissions and matching songs with list data", async () => {
  const catalog = [
    {
      id: 1,
      title: "Song",
      author: "Artist",
      tags: ["focus"]
    },
    {
      id: 2,
      title: "song",
      author: "ARTIST",
      tags: []
    },
    {
      id: 3,
      title: "Different",
      author: "Artist",
      tags: []
    },
  ]

  const memberships = {
    1: [{ id: "p1", slug: "first", title: "First" }, { id: "p2", slug: "other", title: "Other" }],
    2: [{ id: "p2", slug: "other", title: "Other" }],
  }

  const playlistRows = [{ id: "p1", user_id: "owner" }, { id: "p2", user_id: "other" }]

  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
    from(table) {
      if (table === "19_songs") return { select: () => ({ order: () => ({ range: async () => ({ data: catalog, error: null }) }) }) }
      assert.equal(table, "19_playlists")
      return { select: () => ({ in: async () => ({ data: playlistRows, error: null }) }) }
    },
  }

  const deps = {
    "server-only": {},
    react: { cache: fn => fn },
    "@/actions/playlists": { getUserSongPlaylists: async () => memberships },
    "@/libs/getOwnerIds": { isOwnerId: () => false },
    "@/libs/supabaseServer": { createServerComponentClient: async () => supabase },
  }

  const loadedModule = { exports: {} }
  const executeModule = new Function("require", "module", "exports", compiled)

  executeModule(name => {
    assert.ok(name in deps, name);
    return deps[name]
  }, loadedModule, loadedModule.exports)

  const [song] = await loadedModule.exports.withSongEditContexts([{ id: "1", title: "Song", author: "Artist" }])
  assert.deepEqual(song.tags, ["focus"])
  assert.deepEqual(song.edit_context.playlists.map(item => [item.id, item.canRemove]), [["p1", true], ["p2", false]])
  assert.deepEqual(song.edit_context.similarSongs, [{ id: "2", playlists: memberships[2] }])
})
