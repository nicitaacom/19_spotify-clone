import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import ts from "typescript"

const source = await readFile(new URL("../app/api/playlists/[id]/songs/[songId]/route.ts", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const playlistId = "11111111-1111-4111-8111-111111111111"
const otherPlaylistId = "22222222-2222-4222-8222-222222222222"

function setup({ userId = "owner", paid = false, purchased = false } = {}) {
  const tables = {
    "19_playlists": [{ id: playlistId, user_id: "owner" }, { id: otherPlaylistId, user_id: "owner" }],
    "19_playlist_songs": [{ playlist_id: playlistId, song_id: 17 }, { playlist_id: otherPlaylistId, song_id: 17 }],
    "19_song_access": [{ playlist_id: playlistId, song_id: 17, is_paid: paid }, { playlist_id: otherPlaylistId, song_id: 17, is_paid: false }],
    "19_playlist_orders": purchased ? [{ id: "order", playlist_id: playlistId, status: "paid" }] : [],
    "19_songs": [{ id: 17, user_id: "owner", song_path: "song.mp3" }],
  }

  const operations = []

  const admin = {
    from(table) {
      let operation = "select"
      const filters = []

      const query = {
        select: () => query,
        delete: () => {
          operation = "delete";
          return query
        },
        update: () => {
          operation = "update";
          return query
        },
        eq: (key, value) => {
          filters.push(row => row[key] === value);
          return query
        },
        in: (key, values) => {
          filters.push(row => values.includes(row[key]));
          return query
        },
        limit: () => query,
        maybeSingle: async () => ({ data: tables[table].find(row => filters.every(filter => filter(row))) ?? null, error: null }),
        then: resolve => {
          operations.push({ table, operation })
          const rows = tables[table].filter(row => filters.every(filter => filter(row)))
          if (operation === "delete") tables[table] = tables[table].filter(row => !filters.every(filter => filter(row)))
          return Promise.resolve({ data: rows, error: null }).then(resolve)
        },
      }

      return query
    },
  }

  class NextResponse extends Response {
    static json(body, options) { return new NextResponse(JSON.stringify(body), options) }
  }

  const dependencies = {
    "next/server": { NextResponse },
    "@/libs/commerceAdmin": { commerceAdmin: admin },
    "@/libs/commerceHttp": { requireCommerceUser: async () => ({ id: userId }), isId: () => true, commerceError: error => { throw error } },
    "@/libs/getOwnerIds": { isOwnerId: () => false },
  }

  const compiledModule = { exports: {} }
  const executeModule = new Function("require", "module", "exports", compiled)
  executeModule(name => dependencies[name], compiledModule, compiledModule.exports)
  return { tables, operations, remove: () => compiledModule.exports.DELETE(new Request("https://example.invalid"), { params: Promise.resolve({ id: playlistId, songId: "17" }) }) }
}

test("removing a track preserves its song record and other playlist membership", async () => {
  const state = setup()
  assert.equal((await state.remove()).status, 200)
  assert.deepEqual(state.tables["19_playlist_songs"], [{ playlist_id: otherPlaylistId, song_id: 17 }])
  assert.deepEqual(state.tables["19_song_access"], [{ playlist_id: otherPlaylistId, song_id: 17, is_paid: false }])
  assert.deepEqual(state.tables["19_songs"], [{ id: 17, user_id: "owner", song_path: "song.mp3" }])
  assert.equal(state.operations.some(operation => operation.table === "19_songs"), false)
})

test("a different user cannot remove a track and an active purchase protects the last paid track", async () => {
  const other = setup({ userId: "other" })
  assert.equal((await other.remove()).status, 404)
  assert.equal(other.tables["19_playlist_songs"].length, 2)
  const purchased = setup({ paid: true, purchased: true })
  assert.equal((await purchased.remove()).status, 409)
  assert.equal(purchased.tables["19_playlist_songs"].length, 2)
})
