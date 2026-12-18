import { httpErrorMessage } from "@/libs/errorText"
import { MAX_SONG_TAGS, normalizeSongTags } from "@/libs/songTags"

export async function fetchBilingualSongTags(tags: string[], signal?: AbortSignal): Promise<string[]> {
  const current = normalizeSongTags(tags)
  if (current.length === 0 || current.length >= MAX_SONG_TAGS) return current
  const response = await fetch("/api/songs/tag-translations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tags: current }),
    signal,
  })
  const bodyText = await response.text()

  if (!response.ok) {
    throw new Error(httpErrorMessage({
      action: "Translate song tags",
      status: response.status,
      statusText: response.statusText,
      url: response.url,
      bodyText,
      contentType: response.headers.get("content-type") ?? "",
    }))
  }

  const body = JSON.parse(bodyText) as { tags?: unknown }
  return normalizeSongTags(body.tags)
}
