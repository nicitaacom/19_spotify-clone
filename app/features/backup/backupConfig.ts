import { IMAGE_MIME_BY_EXTENSION } from "@/libs/imageFiles"

export const BACKUP_ROW_BATCH_SIZE = 500
export const BACKUP_FILE_BATCH_SIZE = 100

export type BackupTableName = "19_songs" | "19_liked_songs" | "19_playlists" | "19_playlist_songs" | "19_song_access" | "19_playlist_commerce"

export interface BackupTableConfig {
  name: BackupTableName
  onConflict: string
  scope: "user" | "playlist"
  columns: string[]
  numericColumns: string[]
  arrayColumns: string[]
}

// FK order for both the current archive and older four-table CSV backups.
export const BACKUP_TABLES: BackupTableConfig[] = [
  {
    name: "19_songs",
    onConflict: "id",
    scope: "user",
    columns: ["id", "user_id", "created_at", "title", "author", "song_path", "image_path", "size_bytes", "tags"],
    numericColumns: ["id", "size_bytes"],
    arrayColumns: ["tags"],
  },
  {
    name: "19_liked_songs",
    onConflict: "user_id,song_id",
    scope: "user",
    columns: ["user_id", "song_id", "created_at"],
    numericColumns: ["song_id"],
    arrayColumns: [],
  },
  {
    name: "19_playlists",
    onConflict: "id",
    scope: "user",
    columns: ["id", "user_id", "slug", "title", "description", "visibility", "cover_image_path", "created_at", "updated_at"],
    numericColumns: [],
    arrayColumns: [],
  },
  {
    name: "19_playlist_songs",
    onConflict: "playlist_id,song_id",
    scope: "playlist",
    columns: ["playlist_id", "song_id", "position", "created_at"],
    numericColumns: ["song_id", "position"],
    arrayColumns: [],
  },
  {
    name: "19_song_access",
    onConflict: "playlist_id,song_id",
    scope: "playlist",
    columns: ["playlist_id", "song_id", "is_paid", "requires_login"],
    numericColumns: ["song_id"],
    arrayColumns: [],
  },
  {
    name: "19_playlist_commerce",
    onConflict: "playlist_id",
    scope: "playlist",
    columns: ["playlist_id", "price_cents", "youtube_url", "sales_enabled"],
    numericColumns: ["price_cents"],
    arrayColumns: [],
  },
]

export const BACKUP_BUCKETS = ["songs", "images"] as const
export type BackupBucket = (typeof BACKUP_BUCKETS)[number]

export function isBackupBucket(value: unknown): value is BackupBucket {
  return value === "songs" || value === "images"
}

export function getBackupContentType(bucket: BackupBucket, path: string): string | undefined {
  const extension = path.split(".").pop()?.toLowerCase() ?? ""
  if (bucket === "images") return Object.hasOwn(IMAGE_MIME_BY_EXTENSION, extension) ? IMAGE_MIME_BY_EXTENSION[extension] : undefined
  if (extension === "m4a") return "audio/mp4"
  if (extension === "mp3") return "audio/mpeg"
}

export interface BackupFileRef {
  bucket: BackupBucket
  path: string
  contentType: string
  downloadUrl: string
}
