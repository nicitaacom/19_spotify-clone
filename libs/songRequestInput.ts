import type { Database } from "@/app/interfaces/types_db"
import { IMAGE_MIME_BY_EXTENSION } from "@/libs/imageFiles"
import { MAX_SONG_UPLOAD_BYTES, SONG_CONTENT_TYPES } from "@/libs/songUploadLimits.mjs"

export const SONG_REQUEST_TITLE_LIMIT = 200
export const SONG_REQUEST_URL_LIMIT = 2048
export const songRequestReviewStatuses = ["pending", "approved", "rejected"] as const
export const SONG_REQUEST_PAGE_SIZE = 25

type Functions = Database["public"]["Functions"]
export type SongRequestQuota = Functions["get_song_request_quotas"]["Returns"][number]
export type SongRequestDraft = Functions["get_song_request_draft"]["Returns"][number]
export type SongRequestReviewStatus = (typeof songRequestReviewStatuses)[number]
export type SongRequestDecision = "approve" | "reject"

export type SongRequestState = { quota: SongRequestQuota; draft: SongRequestDraft | null }
export type SongRequestActivity = { label: string; percent?: number }
export type StartSongRequestResult = SongRequestState & { submitted: boolean }
export type SongRequestMedia = {
  audio: { url: string; name: string; type: string }
  cover: { url: string; name: string; type: string }
}

export type SongRequestReviewItem = {
  id: string
  title: string
  author: string
  audio_url: string | null
  user_id: string | null
  submitted_at: string | null
  published_at: string | null
  published_song_id: number | null
  submitter: string
  media: SongRequestMedia | null
}

export const songRequestAssetKinds = ["audio", "cover"] as const
export type SongRequestAssetKind = (typeof songRequestAssetKinds)[number]

export const songRequestAssetRules = {
  audio: {
    bucket: "song-request-audio", label: "Audio file", formats: "MP3 or M4A up to 50 MiB",
    maxBytes: MAX_SONG_UPLOAD_BYTES, mimeTypes: SONG_CONTENT_TYPES,
  },
  cover: {
    bucket: "song-request-covers", label: "Cover image", formats: "JPG, PNG, WebP, or AVIF up to 5 MB",
    maxBytes: 5_000_000, mimeTypes: IMAGE_MIME_BY_EXTENSION,
  },
} satisfies Record<SongRequestAssetKind, { bucket: string; label: string; formats: string; maxBytes: number; mimeTypes: Readonly<Record<string, string>> }>

function invalidFile(kind: SongRequestAssetKind) {
  const rule = songRequestAssetRules[kind]
  return new Error(`${rule.label} must be ${rule.formats}.`)
}

export function songRequestAssetType(kind: SongRequestAssetKind, extension: string): string | undefined {
  const types = songRequestAssetRules[kind].mimeTypes
  return Object.hasOwn(types, extension) ? types[extension] : undefined
}

export function songRequestFileType(kind: SongRequestAssetKind, file: File | null) {
  const extension = file?.name.split(".").pop()?.toLowerCase() ?? ""
  const type = songRequestAssetType(kind, extension)
  if (!file || !type || file.size < 1 || file.size > songRequestAssetRules[kind].maxBytes) throw invalidFile(kind)
  const browserType = file.type.toLowerCase()
  const knownAudioAlias = (extension === "m4a" && browserType === "audio/x-m4a") || (extension === "mp3" && browserType === "audio/mp3")

  if (browserType && browserType !== type && browserType !== "application/octet-stream" && !knownAudioAlias) {
    throw invalidFile(kind)
  }

  return { extension, type }
}

function parseAudioUrl(value: unknown) {
  if (value == null || (typeof value === "string" && !value.trim())) return null
  if (typeof value !== "string") throw new Error("Enter a valid HTTPS audio URL.")

  try {
    const url = new URL(value.trim())
    if (url.protocol === "https:" && !url.username && !url.password && url.href.length <= SONG_REQUEST_URL_LIMIT) return url.href
  } catch {
    // Invalid URLs use the same form message as unsupported URLs.
  }

  throw new Error("Enter a valid HTTPS audio URL.")
}

export function parseSongRequestInput(body: Record<string, unknown>) {
  const title = typeof body.title === "string" ? body.title.trim() : ""
  const author = typeof body.author === "string" ? body.author.trim() : ""

  if (!title || !author || title.length > SONG_REQUEST_TITLE_LIMIT || author.length > SONG_REQUEST_TITLE_LIMIT) {
    throw new Error(`Enter a title and artist of up to ${SONG_REQUEST_TITLE_LIMIT} characters each.`)
  }

  const audioExtension = typeof body.audioExtension === "string" ? body.audioExtension : ""
  const coverExtension = typeof body.coverExtension === "string" ? body.coverExtension : ""
  if (!songRequestAssetType("audio", audioExtension)) throw invalidFile("audio")
  if (!songRequestAssetType("cover", coverExtension)) throw invalidFile("cover")

  return { title, author, audioUrl: parseAudioUrl(body.audioUrl), audioExtension, coverExtension }
}
