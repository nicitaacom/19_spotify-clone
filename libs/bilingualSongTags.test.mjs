import test from "node:test"
import assert from "node:assert/strict"
import { mergeBilingualTags, modelMessageText, translationsFromModel } from "./bilingualSongTagUtils.mjs"
import { MAX_SONG_TAGS, normalizeSongTags } from "./songTags.ts"

const acceptTag = item => {
  try { return normalizeSongTags([item])[0] ?? "" } catch { return "" }
}

test("model pairs keep a translation only when the alphabet changes", () => {
  const tags = ["visualization", "жоско", "hard"]

  assert.deepEqual(translationsFromModel({
    pairs: [
      {
        tag: "visualization",
        translation: "визуализация"
      },
      {
        tag: "visualization",
        translation: "представление"
      },
      {
        tag: "hard",
        translation: "hardcore"
      },
      {
        tag: "жоско",
        translation: "hard"
      },
      {
        tag: "missing",
        translation: "вайб"
      },
      {
        tag: "visualization",
        translation: 2
      },
    ],
  }, tags), ["визуализация", "hard"])

  assert.deepEqual(translationsFromModel({}, tags), [])
  assert.deepEqual(translationsFromModel(null, tags), [])
})

test("merged tags keep the originals and drop duplicates and invalid text", () => {
  assert.deepEqual(
    mergeBilingualTags(["visualization", "hard"], ["визуализация", "hard", "<script>", "жестко"], acceptTag, MAX_SONG_TAGS),
    ["visualization", "hard", "визуализация", "жестко"],
  )
})

test("50 entered tags retain at most 14 valid new translations", () => {
  const tags = Array.from({ length: 50 }, (_, index) => `tag${index}`)
  const translations = ["<script>", "tag0", ...Array.from({ length: 30 }, (_, index) => `метка${index}`)]
  const merged = mergeBilingualTags(tags, translations, acceptTag, MAX_SONG_TAGS)
  assert.deepEqual(merged, [...tags, ...translations.slice(2, 16)])
  assert.deepEqual(normalizeSongTags(merged), merged)
})

test("a full 64-tag list stays unchanged when translations are offered", () => {
  const tags = Array.from({ length: 64 }, (_, index) => `tag${index}`)
  assert.deepEqual(mergeBilingualTags(tags, ["ещё"], acceptTag, MAX_SONG_TAGS), tags)
  assert.deepEqual(mergeBilingualTags(tags, ["tag0", "<script>"], acceptTag, MAX_SONG_TAGS), tags)
})

test("a message can be a string or a list of text parts", () => {
  assert.equal(modelMessageText('{"add":["vibe"]}'), '{"add":["vibe"]}')
  assert.equal(modelMessageText([{ text: '{"add":' }, { text: '["вайб"]}' }]), '{"add":["вайб"]}')
  assert.equal(modelMessageText(null), "")
})
