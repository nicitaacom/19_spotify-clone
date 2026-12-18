import { canonicalTag, normalizeTagList, tagGroups, inferPlaylistGenreTags } from "../config/music-tags.mjs"
export { inferPlaylistGenreTags }
export const MAX_SONG_TAGS = 64
export const MAX_ENTERED_SONG_TAGS = MAX_SONG_TAGS
export const MAX_MUSIC_QUERY_TAGS = 32
export const MAX_SONG_TAG_LENGTH = 32
export const SONG_TAG_SUGGESTIONS = Array.from(new Set(["sad", "happy", "energy", "slow", "fast", ...Object.values(tagGroups).flat()]))

export function normalizeSongTags(value: unknown): string[] {
  return normalizeTagList(value, MAX_SONG_TAGS)
}

export function songTagDatabaseError(error: unknown): string | null {
  if (!error || typeof error !== "object") return null
  const issue = error as { code?: unknown; message?: unknown }
  if (issue.code !== "23514" || typeof issue.message !== "string" || !issue.message.includes("19_songs_tags_valid")) return null
  return "The database rejected the song tags, so the song was not saved. The database could not explain which tags failed; your tags remain in the form."
}

export async function diagnoseSongTagDatabaseError(error: unknown, tags: string[], validate: (tags: string[]) => Promise<boolean | null>): Promise<string | null> {
  const fallback = songTagDatabaseError(error)
  if (!fallback) return null

  try {
    const check = async (list: string[]) => {
      const result = await validate(list)
      if (typeof result !== "boolean") throw new Error("Tag check unavailable")
      return result
    }

    if (await check(tags)) return "The database rejected the saved tag list, although it now accepts the submitted tags. The song was not saved; your tags remain in the form."
    let lower = 0, upper = MAX_SONG_TAGS

    while (lower < upper) {
      const middle = Math.ceil((lower + upper) / 2)

      if (await check(Array.from({ length: middle }, (_, index) => `diagnostictag${index}`))) lower = middle
      else upper = middle - 1
    }

    if (tags.length > lower) return `The database accepts at most ${lower} tags, but this song has ${tags.length}. The song was not saved; your tags remain in the form.`
    if (!tags.length) return fallback
    lower = 1;
    upper = tags.length

    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2)

      if (await check(tags.slice(0, middle))) lower = middle + 1
      else upper = middle
    }

    const tag = tags[lower - 1]
    if (!(await check([tag]))) return `The database rejected tag ${JSON.stringify(tag)}. The song was not saved; edit or remove that tag and save again.`
    return `The database rejected tag ${JSON.stringify(tag)} together with the tags before it. The song was not saved; edit or remove that tag and save again.`
  } catch { return fallback }
}

export function parseSongTags(value: unknown): string[] {
  if (value === null || value === undefined) return []

  if (typeof value === "string") {
    try { value = JSON.parse(value) }
    catch { throw new Error("Tags must be a list of text labels.") }
  }

  return normalizeSongTags(value)
}

export function songTagsWithDraft(tags: string[], draft: string, index = tags.length, maximum = MAX_SONG_TAGS): string[] {
  const position = Number.isInteger(index) ? Math.max(0, Math.min(index, tags.length)) : tags.length
  const result = normalizeSongTags([...tags.slice(0, position), ...draft.split(/[,\r\n]+/).filter(tag => tag.trim()), ...tags.slice(position)])
  if (result.length > maximum) throw new Error(`Use up to ${maximum} tags.`)
  return result
}

const PLAYLIST_SUGGESTION_LIMIT = 8
const PLAYLIST_AUTOFILL_LIMIT = 2

export type RecentPlaylistSong = { addedAt: string; tags: string[] }

// Playlist suggestions use English-style labels. Stored tags do not record their language,
// so this filters by script rather than trying to guess the language of arbitrary words.
const isEnglishStylePlaylistTag = (tag: string) => /^(?=.*[a-z])[a-z0-9 _-]+$/i.test(tag)

/** Rank eligible playlist tags by the number of songs using them. */
export function popularPlaylistTags(entries: RecentPlaylistSong[]): { autofill: string[]; top: string[] } {
  const songs = entries
    .filter(entry => entry.addedAt)
    .sort((earlier, later) => later.addedAt.localeCompare(earlier.addedAt))
  const stats = new Map<string, { count: number; newestIndex: number; order: number }>()
  let order = 0

  songs.forEach((song, index) => {
    const seenOnSong = new Set<string>()

    for (const tag of song.tags) {
      if (!tag || seenOnSong.has(tag)) continue
      seenOnSong.add(tag)
      const current = stats.get(tag)

      if (current) current.count += 1
      else stats.set(tag, { count: 1, newestIndex: index, order: order++ })
    }
  })

  const ranked: [string, { count: number; newestIndex: number; order: number }][] = []
  stats.forEach((stat, tag) => ranked.push([tag, stat]))

  ranked.sort((first, second) => {
    if (second[1].count !== first[1].count) return second[1].count - first[1].count
    if (first[1].newestIndex !== second[1].newestIndex) return first[1].newestIndex - second[1].newestIndex
    return first[1].order - second[1].order
  })

  const topRanked = ranked.filter(([tag]) => isEnglishStylePlaylistTag(tag)).slice(0, PLAYLIST_SUGGESTION_LIMIT)
  return {
    top: topRanked.map(([tag]) => tag),
    autofill: topRanked.filter(([, stat]) => stat.count >= 2).slice(0, PLAYLIST_AUTOFILL_LIMIT).map(([tag]) => tag),
  }
}

// Retained for callers that still use the previous helper name.
export const recentPlaylistTags = popularPlaylistTags

export function filterDismissedPlaylistTags(tags: string[], dismissedTags: string[]): string[] {
  const dismissed = new Set(dismissedTags)
  return tags.filter(tag => !dismissed.has(tag))
}

export function removedPlaylistTags(previousTags: string[], nextTags: string[]): string[] {
  const next = new Set(nextTags)
  return previousTags.filter(tag => !next.has(tag))
}

const MAX_MATCHED_SONG_TAGS = 3

/** Tag values to match in search: the canonical label, plus the typed text when it differs. */
export function songTagSearchValues(query: string): string[] {
  const typed = query.trim().normalize("NFC").toLowerCase()
  if (!typed) return []
  const canonical = canonicalTag(typed)
  return canonical === typed || !canonical ? [typed] : [canonical, typed]
}

/** Tags that explain why a song matched a search query. Exact and alias matches come first. */
export function matchedSongTags(tags: string[] | null | undefined, query: string): string[] {
  const needle = query.trim().normalize("NFC").toLowerCase()
  if (!needle || !tags?.length) return []
  const canonical = canonicalTag(needle)
  const exact: string[] = []
  const partial: string[] = []

  for (const tag of tags) {
    if (!tag) continue
    const value = tag.toLowerCase()

    if (value === needle || value === canonical) exact.push(tag)
    else if (needle.length >= 2 && value.includes(needle)) partial.push(tag)
  }

  return [...exact, ...partial].slice(0, MAX_MATCHED_SONG_TAGS)
}
