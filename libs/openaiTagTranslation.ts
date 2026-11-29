import { mergeBilingualTags } from "./bilingualSongTags"
import { requestTagTranslations } from "./requestTagTranslations.mjs"
import { MAX_SONG_TAGS, normalizeSongTags } from "./songTags"

export async function bilingualSongTags(tags: string[]): Promise<string[]> {
  const current = normalizeSongTags(tags)
  const available = MAX_SONG_TAGS - current.length
  if (current.length === 0 || available <= 0) return current
  return mergeBilingualTags(current, await requestTagTranslations(current, available) as string[])
}
