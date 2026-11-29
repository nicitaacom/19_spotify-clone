import assert from "node:assert/strict"
import test from "node:test"
import { addTarEntry, finalizeTar, parseTar } from "./tarClient.ts"
import { parseCsv, toCsv } from "./csvClient.ts"

test("backup CSV keeps multiline and quoted fields during restore", () => {
  const rows = [{ id: 1, title: 'One, "two"\nthree', image_path: null }]
  const [restored] = parseCsv(toCsv(rows))
  assert.deepEqual({ ...restored }, { id: "1", title: rows[0].title, image_path: null })
  assert.equal(Object.getPrototypeOf(restored), null)
})

test("tar archives preserve long UTF-8 paths and reject truncated entries", () => {
  const name = `storage/images/${"夜".repeat(45)}.png`
  const chunks = []
  addTarEntry(chunks, name, Buffer.from("cover bytes"))
  const archive = finalizeTar(chunks)
  assert.equal(parseTar(archive).get(name)?.toString(), "cover bytes")
  assert.throws(() => parseTar(archive.subarray(0, 513)), /invalid or truncated entry/i)
})
