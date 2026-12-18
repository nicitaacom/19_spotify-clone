import { NextResponse } from "next/server"
import { commerceAdmin } from "@/libs/commerceAdmin"
import { isId, libraryUnavailableResponse, privateNoStore } from "@/libs/commerceHttp"
import { normalizeYoutubePlaylist, parsePlaylistPrice } from "@/libs/commerceRules"
import { backupErrorBody } from "@/libs/errorText"
import { isStorageObjectPath } from "@/libs/storageObjectPath"
import type { BackupBucket, BackupTableConfig } from "@/app/features/backup/backupConfig"
import type { Json } from "@/app/interfaces/types_db"

export const backupHeaders = privateNoStore
const BACKUP_PAGE_SIZE = 200

export function backupRequestError(error: unknown) {
  return libraryUnavailableResponse(error) ?? NextResponse.json(backupErrorBody(error), { status: 500, headers: backupHeaders })
}

export async function readBackupPages<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = []

  for (let start = 0; ; start += BACKUP_PAGE_SIZE) {
    const { data, error } = await read(start, start + BACKUP_PAGE_SIZE - 1)
    if (error) throw error
    const page = data ?? []
    rows.push(...page)
    if (page.length < BACKUP_PAGE_SIZE) return rows
  }
}

export async function ownedBackupPaths(userId: string, bucket: BackupBucket, paths: string[]) {
  if (!paths.length) return []
  const { data, error } = await commerceAdmin.rpc("owned_backup_paths", { p_user_id: userId, p_bucket: bucket, p_paths: paths })
  if (error) throw error
  return data ?? []
}

export async function signBackupDownloads(bucket: BackupBucket, paths: unknown[], expiresIn: number) {
  const requested = new Set(paths.filter(isStorageObjectPath))
  const urlsByPath = new Map<string, string>()
  if (!requested.size) return urlsByPath
  const { data, error } = await commerceAdmin.storage.from(bucket).createSignedUrls(Array.from(requested), expiresIn)
  if (error) throw error

  for (const file of data ?? []) {
    if (file.path && requested.has(file.path) && file.signedUrl && !file.error) urlsByPath.set(file.path, file.signedUrl)
  }

  return urlsByPath
}

function validateColumn(config: BackupTableConfig, column: string, value: unknown): Json {
  if (column === "id" || column === "playlist_id" || column === "song_id") {
    if (column === "song_id" || (column === "id" && config.name === "19_songs")) {
      if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value
    } else if (isId(value)) {
      return value.toLowerCase()
    }

    throw new Error(`Invalid ${column}.`)
  }

  if (column.endsWith("_path")) {
    if (value === null || isStorageObjectPath(value)) return value
    throw new Error(`Invalid storage object path in ${column}.`)
  }

  if (column === "visibility") {
    if (value === "public" || value === "unlisted" || value === "private") return value
    throw new Error("Invalid playlist visibility.")
  }

  if (column === "slug") {
    if (typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value)) return value
    throw new Error("Invalid playlist URL slug.")
  }

  if (column === "price_cents") return parsePlaylistPrice(value)
  if (column === "youtube_url") return normalizeYoutubePlaylist(value)

  if (column === "is_paid" || column === "requires_login" || column === "sales_enabled") {
    if (value === true || value === "true") return true
    if (value === false || value === "false") return false
    throw new Error(`Invalid ${column} setting.`)
  }

  if (column === "tags") {
    if (Array.isArray(value) && value.length <= 256 && value.every(tag => typeof tag === "string" && tag.length <= 1000)) return value as string[]
    throw new Error("Invalid song tags.")
  }

  if (column === "position" || column === "size_bytes") {
    if (column === "size_bytes" && value === null) return null
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && (column !== "position" || value <= 2147483647)) return value
    throw new Error(`Invalid ${column}.`)
  }

  if (value === null || (typeof value === "string" && value.length <= 10000)) return value
  throw new Error(`Invalid ${column}.`)
}

export type RestoreRow = Record<string, Json>

export function validateRestoreRows(config: BackupTableConfig, rows: unknown[], userId: string) {
  const primaryColumns = config.onConflict.split(",")
  const seen = new Set<string>()

  return rows.map((input, index) => {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error(`Row ${index + 1} must be an object.`)
    const row: RestoreRow = {}

    for (const column of config.columns) {
      if (column === "user_id") row.user_id = userId
      else if (Object.hasOwn(input, column)) row[column] = validateColumn(config, column, (input as Record<string, unknown>)[column])
    }

    const required = [...primaryColumns]
    if (config.name === "19_playlist_songs") required.push("position")
    if (config.name === "19_song_access") required.push("is_paid")
    if (config.name === "19_playlist_commerce") required.push("youtube_url")
    if (required.some(column => row[column] == null)) throw new Error(`Row ${index + 1} is missing a required field.`)

    const key = primaryColumns.map(column => row[column]).join("/")
    if (seen.has(key)) throw new Error(`Row ${index + 1} has a duplicate key.`)
    seen.add(key)
    return row
  })
}
