import "server-only"
import { cache } from "react"
import { commerceAdmin as admin } from "@/libs/commerceAdmin"
import { isSupabaseGatewayUnauthorized, logSupabaseServiceRoleRejected } from "@/libs/supabaseGatewayError"
import { createServerComponentClient } from "@/libs/supabaseServer"
import { getOwnerIds, isOwnerId } from "@/libs/getOwnerIds"
import { DEFAULT_PLAYLIST_PRICE, isPlaylistPurchaseAvailable } from "@/libs/commerceRules"
import { lockedSongTitle } from "@/libs/lockedSongTitle"
import { isLibrarySchemaMissing, warnLibrarySchemaMissing } from "@/libs/librarySchema"
import type { Playlist, PlaylistCommerce, Song } from "@/types"

export function isCommerceSchemaMissing(error: unknown) {
  const e = error as { code?: string; message?: string }
  if (isLibrarySchemaMissing(error)) return true
  return ["42P01", "PGRST205"].includes(e?.code ?? "") &&
    /19_(playlist_commerce|playlist_orders|song_access)/.test(e?.message ?? "")
}

export const getViewer = cache(async () => {
  const client = await createServerComponentClient()
  const {
    data: { user },
  } = await client.auth.getUser()
  const userId = user?.is_anonymous ? null : user?.id ?? null
  return { id: userId, isOwner: isOwnerId(userId) }
})

export const purchasedPlaylists = cache(async (userId: string | null) => {
  if (!userId) return new Set<string>()
  const { data, error } = await admin
    .from("19_playlist_orders")
    .select("playlist_id")
    .eq("user_id", userId)
    .eq("status", "paid")
  if (error) throw error
  return new Set((data ?? []).map(order => order.playlist_id))
})

type SongAccess = Pick<Song, "is_paid" | "requires_login" | "login_restricted" | "login_required" | "can_play" | "unlock_slug">

export async function getSongAccess(songIds: string[], viewer: { id: string | null }, playlistId?: string) {
  const ids = Array.from(new Set(songIds.map(Number))).filter(id => Number.isSafeInteger(id) && id > 0)
  const access = new Map<string, SongAccess>()
  const adminIds = getOwnerIds()
  // Bound the number of result rows per RPC. Each result is resolved from a single DB snapshot.
  for (let start = 0; start < ids.length; start += 200) {
    const { data, error } = await admin.rpc("resolve_song_access", {
      p_song_ids: ids.slice(start, start + 200),
      p_user_id: viewer.id,
      p_admin_ids: adminIds,
      p_playlist_id: playlistId ?? null,
    })

    if (error) {
      if (isLibrarySchemaMissing(error)) warnLibrarySchemaMissing()
      throw error
    }

    for (const { song_id, ...flags } of data ?? []) access.set(String(song_id), flags)
  }

  return access
}

function redactSong(song: Song): Song {
  if (song.can_play === true) return song
  let title = "Track unavailable"

  if (!song.access_unavailable && song.login_required) title = "Sign in to listen"
  else if (!song.access_unavailable && song.is_paid) title = lockedSongTitle(song.id)

  return {
    ...song,
    title,
    author: "",
    song_path: "",
    image_path: "",
    tags: [],
    unlock_slug: null,
    can_play: false,
  }
}

export async function withSongAccess(songs: Song[]): Promise<Song[]> {
  try {
    const access = await getSongAccess(
      songs.map(song => String(song.id)),
      await getViewer()
    )
    return songs.map(song => {
      const id = String(song.id)
      const flags = access.get(id)
      return redactSong({ ...song, id, can_play: false, access_unavailable: !flags, ...flags })
    })
  } catch (error) {
    if (isSupabaseGatewayUnauthorized(error)) logSupabaseServiceRoleRejected()
    if (!isCommerceSchemaMissing(error) && !isSupabaseGatewayUnauthorized(error)) throw error
    // Fail closed while commerce tables are being installed so no unknown paid metadata is sent.
    return songs.map(song => redactSong({ ...song, id: String(song.id), can_play: false, access_unavailable: true }))
  }
}

export async function applyPlaylistSongAccess(
  playlistId: string,
  songs: Song[],
  viewer: { id: string | null },
): Promise<Song[]> {
  const access = await getSongAccess(songs.map(song => String(song.id)), viewer, playlistId)
  return songs.map(song => {
    const flags = access.get(String(song.id))
    return { ...song, can_play: false, access_unavailable: !flags, ...flags }
  })
}

export async function getPlaylistCommerce(playlists: Playlist[]): Promise<Map<string, PlaylistCommerce>> {
  try {
    return await loadPlaylistCommerce(playlists)
  } catch (error) {
    if (isSupabaseGatewayUnauthorized(error)) logSupabaseServiceRoleRejected()
    if (!isCommerceSchemaMissing(error) && !isSupabaseGatewayUnauthorized(error)) throw error
    const viewer = await getViewer()
    return new Map(
      playlists.map(p => [
        p.id,
        {
          ready: false,
          price_cents: DEFAULT_PLAYLIST_PRICE,
          sales_enabled: false,
          purchased: false,
          paid_song_count: 0,
          youtube_url: null,
          can_manage: viewer.isOwner && isOwnerId(p.user_id),
        },
      ])
    )
  }
}

async function loadPlaylistCommerce(playlists: Playlist[]): Promise<Map<string, PlaylistCommerce>> {
  if (!playlists.length) return new Map()
  const viewer = await getViewer()
  const ids = playlists.map(p => p.id)
  const [settings, memberships, purchases] = await Promise.all([
    admin.from("19_playlist_commerce").select("*").in("playlist_id", ids),
    admin.from("19_playlist_songs").select("playlist_id,song_id").in("playlist_id", ids),
    purchasedPlaylists(viewer.id),
  ])
  if (settings.error) throw settings.error
  if (memberships.error) throw memberships.error
  const songIds = Array.from(new Set((memberships.data ?? []).map(m => m.song_id)))
  const access = songIds.length
    ? await admin.from("19_song_access").select("playlist_id,song_id").eq("is_paid", true).in("playlist_id", ids).in("song_id", songIds)
    : { data: [], error: null }
  if (access.error) throw access.error
  const settingsByPlaylist = new Map((settings.data ?? []).map(setting => [setting.playlist_id, setting]))
  const paidByPlaylist = new Map<string, Set<number>>()

  for (const item of access.data ?? []) {
    const songs = paidByPlaylist.get(item.playlist_id) ?? new Set<number>()
    songs.add(item.song_id)
    paidByPlaylist.set(item.playlist_id, songs)
  }

  const paidCounts = new Map<string, number>()

  for (const membership of memberships.data ?? []) {
    if (!paidByPlaylist.get(membership.playlist_id)?.has(membership.song_id)) continue
    paidCounts.set(membership.playlist_id, (paidCounts.get(membership.playlist_id) ?? 0) + 1)
  }

  return new Map(
    playlists.map(p => {
      const config = settingsByPlaylist.get(p.id)
      const canManage = viewer.isOwner && isOwnerId(p.user_id)
      const purchased = purchases.has(p.id)
      const paidSongCount = paidCounts.get(p.id) ?? 0
      return [
        p.id,
        {
          ready: true,
          price_cents: config?.price_cents ?? DEFAULT_PLAYLIST_PRICE,
          sales_enabled: isPlaylistPurchaseAvailable({
            paidSongCount,
            visibility: p.visibility,
            ownedBySite: isOwnerId(p.user_id),
          }),
          purchased,
          paid_song_count: paidSongCount,
          youtube_url: canManage || purchased ? config?.youtube_url ?? null : null,
          can_manage: canManage,
        },
      ]
    })
  )
}
