export const RECENT_UPLOAD_MS = 3 * 60 * 1000

export type SongUploadConflict = {
  id: number
  title: string
  author?: string | null
  playlistTitles?: string[]
  tags?: string[]
  canReplace?: boolean
}

export class SongUploadConflictError extends Error {
  song: SongUploadConflict

  constructor(song: SongUploadConflict) {
    super(sameSongExistsMessage(song.title))
    this.name = "SongUploadConflictError"
    this.song = song
  }
}

function readTextList(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every(item => typeof item === "string") ? value : undefined
}

export function readSongUploadConflict(bodyText: string): SongUploadConflict | null {
  try {
    const body = JSON.parse(bodyText)
    const song = body?.song
    return body?.code === "song_exists" && Number.isSafeInteger(song?.id) && song.id > 0 && typeof song.title === "string"
      ? {
          id: song.id,
          title: song.title,
          author: typeof song.author === "string" ? song.author : null,
          playlistTitles: readTextList(song.playlistTitles),
          tags: readTextList(song.tags),
          ...(song.canReplace === false ? { canReplace: false } : {}),
        }
      : null
  } catch {
    return null
  }
}

export const isUploadId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)

export function sameSongExistsMessage(songName: string) {
  return `same song ${songName} already exists`
}

export function isSameSongExistsMessage(message: string) {
  return message.startsWith("same song ") && message.endsWith(" already exists") && message.length > "same song  already exists".length
}

export function sameSongErrorText(bodyText: string) {
  try {
    const body = JSON.parse(bodyText) as { error?: unknown }
    if (typeof body.error === "string" && isSameSongExistsMessage(body.error)) return body.error
  } catch {
    return ""
  }

  return ""
}

export function lockIsStale(startedAtMs: number, nowMs: number, windowMs = RECENT_UPLOAD_MS) {
  return !Number.isFinite(startedAtMs) || nowMs - startedAtMs > windowMs
}

export function isStoredObjectPresent(error: unknown) {
  if (!error || typeof error !== "object") return false
  const record = error as { message?: string; statusCode?: string | number; status?: string | number; error?: string }
  const status = String(record.statusCode ?? record.status ?? "")
  if (status === "409") return true
  const message = `${record.message ?? ""} ${record.error ?? ""}`.toLowerCase()
  return message.includes("already exists") || message.includes("duplicate")
}

export function uploadSlotPath(title: string, author: string) {
  let hash = 5381
  const text = JSON.stringify([title, author]).toLowerCase().replace(/ё/g, "е")
  for (let index = 0; index < text.length; index++) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0
  return `upload-lock/${hash.toString(16)}`
}
