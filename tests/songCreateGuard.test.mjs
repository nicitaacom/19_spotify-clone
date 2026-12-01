import assert from "node:assert/strict"
import test from "node:test"

import { isSameSongExistsMessage, isStoredObjectPresent, lockIsStale, sameSongErrorText, sameSongExistsMessage, uploadSlotPath } from "../libs/songCreateGuard.ts"

test("a repeated song names the title in the error", () => {
  assert.equal(sameSongExistsMessage("Server room"), "same song Server room already exists")
  assert.equal(isSameSongExistsMessage("same song Server room already exists"), true)
  assert.equal(isSameSongExistsMessage("This song is already uploading. Wait for it to finish."), false)
  assert.equal(sameSongErrorText(JSON.stringify({ error: sameSongExistsMessage("Server room") })), "same song Server room already exists")
  assert.equal(sameSongErrorText("{"), "")
})

test("storage 409 and the duplicate message count as the object already being there", () => {
  assert.equal(isStoredObjectPresent({ statusCode: "409", message: "The resource already exists" }), true)
  assert.equal(isStoredObjectPresent({ status: 409 }), true)
  assert.equal(isStoredObjectPresent({ message: "duplicate" }), true)
  assert.equal(isStoredObjectPresent({ message: "network down" }), false)
  assert.equal(isStoredObjectPresent(null), false)
})

test("a lock older than the window can be taken again", () => {
  const now = 1_000_000
  assert.equal(lockIsStale(now - 60_000, now), false)
  assert.equal(lockIsStale(now - 4 * 60_000, now), true)
  assert.equal(lockIsStale(Number.NaN, now), true)
})

test("the same title and author share an upload slot despite case or Cyrillic spelling", () => {
  const first = uploadSlotPath("четвертый всадник", "FACE")
  const second = uploadSlotPath("ЧЕТВЁРТЫЙ ВСАДНИК", "face")
  const otherTitle = uploadSlotPath("другой всадник", "FACE")
  assert.equal(first, second)
  assert.notEqual(first, otherTitle)
  assert.equal(first.startsWith("upload-lock/"), true)
})
