"use strict"

// Name-relationship signals for no-duplicate-export-hard's two-signal matching (body similarity
// alone proved unable to separate accidental duplication from this repo's own deliberate parallel
// families - measured on a full-repo calibration run, 2026-07-17):
//
//   - accidental twin:      decryptEPT vs decryptEPRT   (same leading verb, object differs by 1-2 chars)
//   - deliberate parallel:  getRedisX vs setRedisX      (leading VERB differs - a get/set pair)
//                           acceptX vs declineX          (one word slot swapped for a far-apart word)
//                           updateV_0_6_12 vs _0_6_13    (names identical once digits are removed)
//
// So the name gate is: same leading word + same word multiset (order swap like handleCsvUpload vs
// handleUploadCSV) or a 1-2 char spelling difference, and NEVER a digits-only difference. A pair
// whose names differ in their FIRST word is treated as a deliberate counterpart (get/set, POST/PUT,
// encrypt/decrypt, accept/decline) - like bird species telling each other apart by song even when
// the plumage matches, the leading verb is the identity call sign in this codebase's naming rules.

// Same normalization as no-duplicate-export-easy's canonicalKey - that rule owns EXACT key
// collisions between two exports, this module only ever grades non-identical (or nested) names.
function canonicalKey(name) {
  return name.toLowerCase().replace(/[_-]/g, "")
}

// handleCSVUpload -> [handle, csv, upload], decryptEPT -> [decrypt, ept], updateV_0_6_12 ->
// [update, v, 0, 6, 12] - acronym runs stay one word, digit runs stay their own word.
function splitNameWords(name) {
  return (name.match(/[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+/g) ?? []).map(word => word.toLowerCase())
}

function levenshtein(a, b) {
  if (a === b) return 0
  let previousRow = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const currentRow = [i]
    for (let j = 1; j <= b.length; j++) {
      currentRow[j] = Math.min(previousRow[j] + 1, currentRow[j - 1] + 1, previousRow[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previousRow = currentRow
  }
  return previousRow[b.length]
}

// Precomputed once per registry entry - pair checks then only compare precomputed fields.
function buildNameProfile(name) {
  const words = splitNameWords(name)
  const key = canonicalKey(name)
  return {
    key,
    words,
    wordsKey: [...words].sort().join("|"),
    firstWord: words[0] ?? "",
    digitlessKey: key.replace(/[0-9]/g, ""),
  }
}

// Exactly one word slot differs and the two words in that slot are lexically far apart
// (accept|decline, desktop|mobile) - the deliberate-parallel naming signature. A 1-2 char slot
// difference (ept|eprt) is a twin, not a counterpart, and stays eligible.
function hasContrastSlot(profileA, profileB) {
  const wordsA = profileA.words
  const wordsB = profileB.words
  if (wordsA.length !== wordsB.length) return false
  let differingSlot = -1
  for (let i = 0; i < wordsA.length; i++) {
    if (wordsA[i] === wordsB[i]) continue
    if (differingSlot !== -1) return false
    differingSlot = i
  }
  if (differingSlot === -1) return false
  return levenshtein(wordsA[differingSlot], wordsB[differingSlot]) >= 3
}

const NAME_DIST_MAX = 2

function namePairSignals(profileA, profileB) {
  const identicalKey = profileA.key === profileB.key
  // |length difference| > NAME_DIST_MAX already proves the distance bound fails - the full
  // Levenshtein run is only paid for close-length names.
  const nameDist =
    Math.abs(profileA.key.length - profileB.key.length) > NAME_DIST_MAX
      ? NAME_DIST_MAX + 1
      : levenshtein(profileA.key, profileB.key)
  return {
    identicalKey,
    wordsEqual: !identicalKey && profileA.wordsKey === profileB.wordsKey,
    nameDist,
    digitFamily: !identicalKey && profileA.digitlessKey === profileB.digitlessKey,
    sameFirstWord: profileA.firstWord === profileB.firstWord,
    contrastSlot: hasContrastSlot(profileA, profileB),
  }
}

module.exports = { buildNameProfile, namePairSignals, NAME_DIST_MAX }
