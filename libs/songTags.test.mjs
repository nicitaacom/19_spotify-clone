import test from "node:test"
import assert from "node:assert/strict"
import { diagnoseSongTagDatabaseError, filterDismissedPlaylistTags, matchedSongTags, parseSongTags, recentPlaylistTags, removedPlaylistTags, songTagDatabaseError, songTagSearchValues, songTagsWithDraft } from "./songTags.ts"

test("song tags survive an API payload with normalized case, Unicode, spacing, and duplicates", () => {
  assert.deepEqual(parseSongTags(JSON.stringify([" HAPPY ", "happy", "lo-fi", " Sa\u0303o  Paulo ", "", "slow"])),
    ["happy", "lofi", "são paulo", "slow"])

  assert.deepEqual(parseSongTags(undefined), [])
  assert.deepEqual(parseSongTags("[]"), [])
})

test("malformed or oversized tags are rejected before song upload or update", () => {
  for (const value of ["happy,slow", '"happy"', '{}', '[null]', '[2]', '["<script>"]', JSON.stringify(["a".repeat(33)]),
    JSON.stringify(Array.from({ length: 65 }, (_, i) => `tag${i}`))]) assert.throws(() => parseSongTags(value))

  assert.deepEqual(parseSongTags(JSON.stringify(Array.from({ length: 64 }, (_, i) => `tag${i}`))),
    Array.from({ length: 64 }, (_, i) => `tag${i}`))
})

test("tag constraint errors explain the database update without exposing the failed row", () => {
  const message = songTagDatabaseError({ code: "23514", message: 'new row violates check constraint "19_songs_tags_valid"', details: "private row" })
  assert.match(message, /database.*song tags/i)
  assert.doesNotMatch(message, /private row/)
  assert.equal(songTagDatabaseError({ code: "23514", message: 'violates check constraint "other_constraint"' }), null)
  assert.equal(songTagDatabaseError({ code: "23505", message: '19_songs_tags_valid' }), null)
})

test("tag constraint diagnostics report the database limit and the actual tag count", async () => {
  const error = { code: "23514", message: 'violates check constraint "19_songs_tags_valid"' }
  const tags = Array.from({ length: 50 }, (_, index) => `tag${index}`)
  const message = await diagnoseSongTagDatabaseError(error, tags, async values => values.length <= 32)
  assert.match(message, /at most 32 tags.*has 50/)
})

test("tag diagnostics identify the tag that the database rejects", async () => {
  const error = { code: "23514", message: 'violates check constraint "19_songs_tags_valid"' }
  assert.match(await diagnoseSongTagDatabaseError(error, ["valid", "badtag", "another"], async values => !values.includes("badtag")), /rejected tag "badtag"/)
  assert.match(await diagnoseSongTagDatabaseError(error, ["a", "b"], async values => values.length !== 2 || values[0] !== "a"), /tag "b" together/)
  assert.match(await diagnoseSongTagDatabaseError(error, ["a"], async () => null), /could not explain/)
  assert.equal(await diagnoseSongTagDatabaseError({ code: "23505" }, ["a"], async () => { throw Error("must not call") }), null)
})

test("invalid tags identify the value and how to fix it", () => {
  assert.throws(() => parseSongTags(JSON.stringify(["valid", "word@home"])), { message: 'Tag "word@home" contains "@" at character 5. Remove it or use a letter, number, space, hyphen or underscore.' })
  assert.throws(() => parseSongTags(JSON.stringify(["_start"])), { message: 'Tag "_start" starts with "_". Start the tag with a letter or number.' })
  assert.throws(() => parseSongTags(JSON.stringify(["a".repeat(33)])), { message: `Tag "${"a".repeat(33)}" is 33 characters long. Shorten it to 32 characters or fewer.` })
})

test("playlist tags fill the labels shared by its songs", () => {
  const result = recentPlaylistTags([
    {
      addedAt: "2026-10-03T00:00:00.000Z",
      tags: ["motivation", "film", "epic", "one-off"]
    },
    {
      addedAt: "2026-10-02T00:00:00.000Z",
      tags: ["motivation", "film", "epic"]
    },
    {
      addedAt: "2026-10-01T00:00:00.000Z",
      tags: ["motivation", "sad"]
    },
  ])
  assert.deepEqual(result.autofill, ["motivation", "film"])
  assert.deepEqual(result.top, ["motivation", "film", "epic", "one-off", "sad"])
})

test("playlist popularity includes songs older than the latest eight", () => {
  const result = recentPlaylistTags([
    {
      addedAt: "2026-10-10T00:00:00.000Z",
      tags: ["newest"]
    },
    {
      addedAt: "2026-10-09T00:00:00.000Z",
      tags: ["second"]
    },
    {
      addedAt: "2026-10-08T00:00:00.000Z",
      tags: ["third"]
    },
    {
      addedAt: "2026-10-07T00:00:00.000Z",
      tags: ["fourth"]
    },
    {
      addedAt: "2026-10-06T00:00:00.000Z",
      tags: ["fifth"]
    },
    {
      addedAt: "2026-10-05T00:00:00.000Z",
      tags: ["sixth"]
    },
    {
      addedAt: "2026-10-04T00:00:00.000Z",
      tags: ["seventh"]
    },
    {
      addedAt: "2026-10-03T00:00:00.000Z",
      tags: ["eighth"]
    },
    {
      addedAt: "2026-10-02T00:00:00.000Z",
      tags: ["chill"]
    },
    {
      addedAt: "2026-10-01T00:00:00.000Z",
      tags: ["chill"]
    },
    {
      addedAt: "2026-09-30T00:00:00.000Z",
      tags: ["chill"]
    },
  ])
  assert.deepEqual(result.top, ["chill", "newest", "second", "third", "fourth", "fifth", "sixth", "seventh"])
  assert.deepEqual(result.autofill, ["chill"])
})

test("playlist suggestions include frequently used tags beyond the two autofilled tags", () => {
  const counts = [["chill", 15], ["focus", 11], ["deep focus", 8], ["концентрация", 6], ["работа", 6], ["глубокая концентрация", 6], ["work", 5], ["фокус", 4]]
  const songs = Array.from({ length: 15 }, (_, index) => ({
    addedAt: `2026-10-${String(20 - index).padStart(2, "0")}`,
    tags: counts.filter(([, count]) => index < count).map(([tag]) => tag),
  }))
  const result = recentPlaylistTags(songs)
  assert.deepEqual(result.autofill, ["chill", "focus"])
  assert.deepEqual(result.top, ["chill", "focus", "deep focus", "work"])
})

test("playlist autofill chooses at most two English-style tags, excluding translations before ranking", () => {
  const result = recentPlaylistTags([
    {
      addedAt: "2026-10-03",
      tags: ["focus", "концентрация", "work", "работа"]
    },
    {
      addedAt: "2026-10-02",
      tags: ["focus", "концентрация", "work", "работа"]
    },
    {
      addedAt: "2026-10-01",
      tags: ["концентрация", "работа", "focus"]
    },
  ])
  assert.deepEqual(result.autofill, ["focus", "work"])
  assert.deepEqual(result.top, ["focus", "work"])
})

test("a playlist with only translated labels does not fill or suggest tags", () => {
  const result = recentPlaylistTags([
    {
      addedAt: "2026-10-02",
      tags: ["концентрация"]
    },
    {
      addedAt: "2026-10-01",
      tags: ["концентрация"]
    },
  ])
  assert.deepEqual(result, { autofill: [], top: [] })
})

test("a removed playlist tag stays out of both suggestions and autofill after upload", () => {
  const removed = removedPlaylistTags(["chill", "focus"], ["focus"])
  assert.deepEqual(removed, ["chill"])

  // Upload success clears the form and recalculates suggestions from the playlist.
  // The removed tag must stay excluded from both lists after that reset.
  assert.deepEqual(filterDismissedPlaylistTags(["chill", "focus"], removed), ["focus"])
  assert.deepEqual(filterDismissedPlaylistTags(["chill"], removed), [])
})

test("removals are remembered even if the tag is not currently in the top suggestions", () => {
  assert.deepEqual(removedPlaylistTags(["chill", "focus", "rare"], ["chill", "focus"]), ["rare"])
})

test("a playlist with one tagged song does not autofill tags used once", () => {
  const result = recentPlaylistTags([{ addedAt: "2026-10-01T00:00:00.000Z", tags: ["film", "film", "epic"] }])
  assert.deepEqual(result.autofill, [])
  assert.deepEqual(result.top, ["film", "epic"])
})

test("tags used once among several songs stay out of autofill but remain ranked suggestions", () => {
  const result = recentPlaylistTags([
    {
      addedAt: "2026-10-03T00:00:00.000Z",
      tags: ["epic"]
    },
    {
      addedAt: "2026-10-02T00:00:00.000Z",
      tags: ["film"]
    },
    {
      addedAt: "2026-10-01T00:00:00.000Z",
      tags: ["sad"]
    },
  ])
  assert.deepEqual(result.autofill, [])
  assert.deepEqual(result.top, ["epic", "film", "sad"])
})

test("search highlights the tag that matched, including an alias", () => {
  assert.deepEqual(songTagSearchValues(" lo-fi "), ["lofi", "lo-fi"])
  assert.deepEqual(songTagSearchValues("fast"), ["fast"])
  assert.deepEqual(matchedSongTags(["russian", "fast", "energy"], "fast"), ["fast"])
  assert.deepEqual(matchedSongTags(["hip-hop", "vibe"], "hip hop"), ["hip-hop"])
  assert.deepEqual(matchedSongTags(["быстрая", "energy"], "быстр"), ["быстрая"])
  assert.deepEqual(matchedSongTags(["sad", "a", "car", "ambient"], "a"), ["a"])
  assert.deepEqual(matchedSongTags([], "fast"), [])
})

test("the last typed tag is saved without requiring Enter, including when all badge slots are occupied", () => {
  assert.deepEqual(songTagsWithDraft(["happy"], " Slow, rainy "), ["happy", "slow", "rainy"])

  assert.deepEqual(songTagsWithDraft(Array.from({ length: 64 }, (_, i) => `tag${i}`), ""),
    Array.from({ length: 64 }, (_, i) => `tag${i}`))

  assert.throws(() => songTagsWithDraft(["happy"], "bad<script>"))
  assert.throws(() => songTagsWithDraft([], Array.from({ length: 65 }, (_, i) => `tag${i}`).join(","), 0, 64), /64/)
})
