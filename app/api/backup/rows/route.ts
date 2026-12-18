import { NextResponse } from "next/server"
import { BACKUP_ROW_BATCH_SIZE, BACKUP_TABLES, type BackupTableConfig } from "@/app/features/backup/backupConfig"
import { commerceAdmin } from "@/libs/commerceAdmin"
import { requireCommerceUser } from "@/libs/commerceHttp"
import { errorText } from "@/libs/errorText"
import { backupHeaders, backupRequestError, readBackupPages, validateRestoreRows, type RestoreRow } from "../backupData"

export const dynamic = "force-dynamic"
export const maxDuration = 60

async function exportRows(config: BackupTableConfig, userId: string, ownedPlaylistIds: string[]) {
  const table = config.name

  if (table === "19_songs" || table === "19_playlists" || table === "19_liked_songs") {
    const key = table === "19_liked_songs" ? "song_id" : "id"
    return readBackupPages((from, to) => commerceAdmin.from(table).select("*").eq("user_id", userId).order(key).range(from, to))
  }

  const rows: unknown[] = []

  for (let start = 0; start < ownedPlaylistIds.length; start += 40) {
    const ids = ownedPlaylistIds.slice(start, start + 40)

    rows.push(...await readBackupPages((from, to) => {
      const query = commerceAdmin.from(table).select("*").in("playlist_id", ids).order("playlist_id")
      if (table !== "19_playlist_commerce") query.order("song_id")
      return query.range(from, to)
    }))
  }

  return rows
}

export async function GET() {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user

  try {
    const ownedPlaylists = await readBackupPages((from, to) => commerceAdmin.from("19_playlists").select("id").eq("user_id", user.id).order("id").range(from, to))
    const playlistIds = ownedPlaylists.map(playlist => playlist.id)
    const tables: Record<string, unknown[]> = {}
    for (const table of BACKUP_TABLES) tables[table.name] = await exportRows(table, user.id, playlistIds)
    return NextResponse.json({ tables }, { headers: backupHeaders })
  } catch (error) {
    return backupRequestError(error)
  }
}

async function restoreRows(config: BackupTableConfig, rows: RestoreRow[], userId: string) {
  if (!rows.length) return 0

  if (config.name === "19_songs" || config.name === "19_playlists" || config.name === "19_song_access") {
    const { data, error } = await commerceAdmin.rpc("restore_library_owner_rows", { p_user_id: userId, p_table: config.name, p_rows: rows })
    if (error) throw error
    return data ?? 0
  }

  let ownedRows = rows

  if (config.scope === "playlist") {
    const ids = Array.from(new Set(rows.map(row => String(row.playlist_id))))
    const ownedIds = new Set<string>()

    for (let start = 0; start < ids.length; start += 40) {
      const { data, error } = await commerceAdmin.from("19_playlists").select("id").eq("user_id", userId).in("id", ids.slice(start, start + 40))
      if (error) throw error
      for (const playlist of data ?? []) ownedIds.add(playlist.id)
    }

    ownedRows = rows.filter(row => ownedIds.has(String(row.playlist_id)))
  }

  if (!ownedRows.length) return 0
  // validateRestoreRows has checked each allowed column and the keys for the chosen table.
  const { error } = await commerceAdmin.from(config.name).upsert(ownedRows as never[], { onConflict: config.onConflict, defaultToNull: false })
  if (error) throw error
  return ownedRows.length
}

export async function POST(request: Request) {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user

  const body = await request.json().catch(() => null)
  const config = BACKUP_TABLES.find(table => table.name === body?.table)
  const rows = body?.rows

  if (!config || !Array.isArray(rows) || rows.length > BACKUP_ROW_BATCH_SIZE) {
    return NextResponse.json({ error: `Choose a backup table and send up to ${BACKUP_ROW_BATCH_SIZE} rows.` }, { status: 400, headers: backupHeaders })
  }

  let validated: RestoreRow[]

  try {
    validated = validateRestoreRows(config, rows, user.id)
  } catch (error) {
    return NextResponse.json({ error: errorText(error) }, { status: 400, headers: backupHeaders })
  }

  try {
    const restored = await restoreRows(config, validated, user.id)
    return NextResponse.json({ rows: restored, skipped: rows.length - restored }, { headers: backupHeaders })
  } catch (error) {
    return backupRequestError(error)
  }
}
