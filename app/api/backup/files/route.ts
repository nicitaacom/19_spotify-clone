import { NextResponse } from "next/server"
import { BACKUP_BUCKETS, BACKUP_FILE_BATCH_SIZE, getBackupContentType, isBackupBucket, type BackupBucket, type BackupFileRef } from "@/app/features/backup/backupConfig"
import { commerceAdmin } from "@/libs/commerceAdmin"
import { requireCommerceUser } from "@/libs/commerceHttp"
import { isStorageObjectPath } from "@/libs/storageObjectPath"
import { backupHeaders, backupRequestError, readBackupPages, signBackupDownloads } from "../backupData"

export const dynamic = "force-dynamic"
export const maxDuration = 60

async function ownedBackupPaths(userId: string, bucket: BackupBucket, paths: string[]) {
  if (!paths.length) return []
  const { data, error } = await commerceAdmin.rpc("owned_backup_paths", { p_user_id: userId, p_bucket: bucket, p_paths: paths })
  if (error) throw error
  return data ?? []
}

export async function GET() {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user

  try {
    const [songs, playlists] = await Promise.all([
      readBackupPages((from, to) => commerceAdmin.from("19_songs").select("song_path,image_path").eq("user_id", user.id).order("id").range(from, to)),
      readBackupPages((from, to) => commerceAdmin.from("19_playlists").select("cover_image_path").eq("user_id", user.id).order("id").range(from, to)),
    ])

    const candidates = {
      songs: songs.map(song => song.song_path),
      images: [...songs.map(song => song.image_path), ...playlists.map(playlist => playlist.cover_image_path)],
    }

    const files: BackupFileRef[] = []

    for (const bucket of BACKUP_BUCKETS) {
      const paths = Array.from(new Set(candidates[bucket].filter(isStorageObjectPath)))

      for (let start = 0; start < paths.length; start += BACKUP_FILE_BATCH_SIZE) {
        const owned = await ownedBackupPaths(user.id, bucket, paths.slice(start, start + BACKUP_FILE_BATCH_SIZE))
        const signed = await signBackupDownloads(bucket, owned, 3600)

        for (const [path, downloadUrl] of Array.from(signed)) {
          const contentType = getBackupContentType(bucket, path) ?? "application/octet-stream"
          files.push({ bucket, path, contentType, downloadUrl })
        }
      }
    }

    return NextResponse.json({ files }, { headers: backupHeaders })
  } catch (error) {
    return backupRequestError(error)
  }
}

export async function POST(request: Request) {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user

  const body = await request.json().catch(() => null)
  const files = body?.files as unknown

  if (!Array.isArray(files) || !files.length || files.length > BACKUP_FILE_BATCH_SIZE) {
    return NextResponse.json({ error: `Send between 1 and ${BACKUP_FILE_BATCH_SIZE} backup files.` }, { status: 400, headers: backupHeaders })
  }

  try {
    const results = []

    for (const bucket of BACKUP_BUCKETS) {
      const paths = Array.from(new Set(files.filter(file => file?.bucket === bucket).map(file => file.path as unknown)))
      const valid = paths.filter(isStorageObjectPath).filter(path => Boolean(getBackupContentType(bucket, path)))
      const owned = new Set(await ownedBackupPaths(user.id, bucket, valid))

      for (const path of paths) {
        if (typeof path !== "string" || !owned.has(path)) {
          results.push({ bucket, path: typeof path === "string" ? path : "", skipped: true, reason: "Unsupported file or path outside your backup. Restore its table rows first." })
          continue
        }

        const { data, error } = await commerceAdmin.storage.from(bucket).createSignedUploadUrl(path, { upsert: true })

        if (error || !data?.signedUrl) {
          results.push({ bucket, path, skipped: true, reason: error?.message ?? "Could not sign this file upload." })
          continue
        }

        results.push({ bucket, path, signedUrl: data.signedUrl })
      }
    }

    for (const file of files) {
      if (isBackupBucket(file?.bucket)) continue
      results.push({ bucket: typeof file?.bucket === "string" ? file.bucket : "", path: typeof file?.path === "string" ? file.path : "", skipped: true, reason: "Unsupported backup bucket." })
    }

    return NextResponse.json({ results }, { headers: backupHeaders })
  } catch (error) {
    return backupRequestError(error)
  }
}
