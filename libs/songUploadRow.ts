import { getUserSongPlaylists } from "@/actions/playlists"
import { supabaseAdmin } from "@/libs/supabaseAdmin"
import { musicTextPattern } from "@/libs/musicTextMatch"
import type { SongUploadConflict } from "@/libs/songCreateGuard"

// The receipt uses exact metadata and size to identify the upload that just finished.
export async function selectDBLatestSongUpload(userId: string, title: string, author: string, size: number) {
  const { data, error } = await supabaseAdmin
    .from("19_songs")
    .select("id, created_at, song_path")
    .eq("user_id", userId)
    .eq("title", title)
    .eq("author", author)
    .eq("size_bytes", size)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw error
  return data?.id ? { id: Number(data.id), createdAt: data.created_at as string | null, songPath: data.song_path } : null
}

const durationOptions = { duration: true, skipCovers: true, skipPostHeaders: true }
const DURATION_TOLERANCE_SECONDS = 1

async function uploadDuration(file: File) {
  try {
    const { parseBlob } = await import("music-metadata")

    return (await parseBlob(file, durationOptions)).format.duration
  } catch {
    return undefined
  }
}

async function storedDuration(path: string | null, size: number | null, signal: AbortSignal) {
  if (!path || signal.aborted) return undefined

  try {
    const { data, error } = await supabaseAdmin.storage.from("songs").download(path, {}, { signal }).asStream()
    if (error || !data) return undefined
    const { parseWebStream } = await import("music-metadata")

    return (await parseWebStream(data, { path, size: size ?? undefined }, durationOptions)).format.duration
  } catch {
    return undefined
  }
}

function hasDuration(duration: number | undefined): duration is number {
  return typeof duration === "number" && Number.isFinite(duration) && duration > 0
}

export function createSongDuplicateCheck(
  userId: string, title: string, author: string, audio: File | { size: number; duration: number | undefined }, replaceId: number | null,
) {
  const titlePattern = `^${musicTextPattern(title)}$`
  const authorPattern = `^${musicTextPattern(author)}$`
  const durations = new Map<string | null, Promise<number | undefined>>()
  let incomingDuration: Promise<number | undefined> | undefined

  const findSameSong = async (): Promise<SongUploadConflict | null> => {
    const request = supabaseAdmin.from("19_songs")
      .select("id,user_id,title,author,tags,song_path,size_bytes")
      .filter("title", "imatch", titlePattern)
    if (author) request.filter("author", "imatch", authorPattern)
    const { data, error } = await request.order("created_at", { ascending: false })
    if (error) throw error

    const candidates = (data ?? []).sort((first, second) => Number(second.user_id === userId) - Number(first.user_id === userId))
    const replacement = candidates.find(song => song.id === replaceId)
    const ordered = replacement ? [replacement, ...candidates.filter(song => song.id !== replaceId)] : candidates

    let possibleDuplicate: SongUploadConflict | null = null
    let signal: AbortSignal | undefined

    for (const song of ordered) {
      const conflict = {
        id: song.id,
        title: song.title ?? title,
        author: song.author,
        tags: song.tags ?? [],
        ...(song.user_id === userId ? {} : { canReplace: false }),
      }

      if (song.size_bytes === audio.size) return conflict

      const uploaded = "duration" in audio ? audio.duration : await (incomingDuration ??= uploadDuration(audio))
      if (!hasDuration(uploaded)) return conflict
      let stored = durations.get(song.song_path)

      if (!stored) {
        signal ??= AbortSignal.timeout(8_000)
        stored = storedDuration(song.song_path, song.size_bytes, signal)
        durations.set(song.song_path, stored)
      }

      const existing = await stored

      if (!hasDuration(existing)) {
        possibleDuplicate ??= conflict
        if (song.id === replaceId) return conflict
        continue
      }

      if (Math.abs(uploaded - existing) <= DURATION_TOLERANCE_SECONDS) return conflict
    }

    return possibleDuplicate
  }

  const findConflict = async (): Promise<SongUploadConflict | null> => {
    const song = await findSameSong()
    if (!song || song.id === replaceId) return song

    const songId = String(song.id)
    const playlists = await getUserSongPlaylists([songId]).catch(() => undefined)

    return { ...song, playlistTitles: playlists && (playlists[songId] ?? []).map(playlist => playlist.title) }
  }

  return findConflict
}
