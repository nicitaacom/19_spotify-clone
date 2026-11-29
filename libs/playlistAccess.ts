import "server-only"
import { cache } from "react"
import { commerceAdmin as admin } from "@/libs/commerceAdmin"
import { isSupabaseGatewayUnauthorized, logSupabaseServiceRoleRejected } from "@/libs/supabaseGatewayError"
import { createServerComponentClient } from "@/libs/supabaseServer"
import { isOwnerId } from "@/libs/getOwnerIds"
import { DEFAULT_PLAYLIST_PRICE, isPlaylistPurchaseAvailable } from "@/libs/commerceRules"
import { lockedSongTitle } from "@/libs/lockedSongTitle"
import type { Playlist, PlaylistCommerce, Song } from "@/types"

export function isCommerceSchemaMissing(error: unknown) {
  const e = error as { code?: string; message?: string }
  return (
    ["42P01", "PGRST205"].includes(e?.code ?? "") &&
    /19_(playlist_commerce|playlist_orders|song_access)/.test(e?.message ?? "")
  )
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

export async function getSongAccess(songIds: string[], viewer: { id: string | null; isOwner: boolean }) {
  if (!songIds.length) return new Map<string, Pick<Song, "is_paid" | "requires_login" | "login_restricted" | "login_required" | "can_play" | "unlock_slug">>()
  const ids = Array.from(new Set(songIds)).map(Number)
  const [settings, memberships, purchases, songOwners] = await Promise.all([
    admin.from("19_song_access").select("*").in("song_id", ids),
    admin.from("19_playlist_songs").select("song_id, playlist_id").in("song_id", ids),
    purchasedPlaylists(viewer.id),
    admin.from("19_songs").select("id,user_id").in("id", ids),
  ])
  if (settings.error) throw settings.error
  if (memberships.error) throw memberships.error
  if (songOwners.error) throw songOwners.error
  const songOwnerById = new Map((songOwners.data ?? []).map(song => [String(song.id), song.user_id]))
  const playlistIds = Array.from(new Set((memberships.data ?? []).map(m => m.playlist_id)))
  const playlists = playlistIds.length
    ? await admin.from("19_playlists").select("id,slug,user_id,visibility").in("id", playlistIds)
    : { data: [], error: null }
  if (playlists.error) throw playlists.error
  const ownedPlaylists = new Set(
    (playlists.data ?? []).filter(playlist => viewer.id !== null && playlist.user_id === viewer.id).map(playlist => playlist.id),
  )
  const playlistVisibility = new Map((playlists.data ?? []).map(playlist => [playlist.id, playlist.visibility]))
  const membershipsBySong = new Map<string, string[]>()
  for (const membership of memberships.data ?? []) {
    const id = String(membership.song_id)
    const items = membershipsBySong.get(id) ?? []
    items.push(membership.playlist_id)
    membershipsBySong.set(id, items)
  }
  const paidBySong = new Map<string, Set<string>>()
  const loginSongs = new Set<string>()
  for (const setting of settings.data ?? []) {
    const id = String(setting.song_id)
    if (setting.requires_login) loginSongs.add(id)
    if (!setting.is_paid) continue
    const paid = paidBySong.get(id) ?? new Set<string>()
    paid.add(setting.playlist_id)
    paidBySong.set(id, paid)
  }
  const eligiblePlaylists = new Map((playlists.data ?? [])
    .filter(playlist => playlist.visibility !== "private" && isOwnerId(playlist.user_id))
    .map((playlist, index) => [playlist.id, { slug: playlist.slug, index }]))
  return new Map(
    songIds.map(id => {
      const memberIds = membershipsBySong.get(id) ?? []
      const paidMemberships = paidBySong.get(id) ?? new Set<string>()
      const paidMemberIds = memberIds.filter(playlistId => paidMemberships.has(playlistId))
      const visibleMemberships = memberIds.filter(playlistId => {
        const visibility = playlistVisibility.get(playlistId)
        return visibility === "public" || visibility === "unlisted" || ownedPlaylists.has(playlistId)
      })
      const requiresLogin = loginSongs.has(id)
      const hasFreeMembership = visibleMemberships.some(playlistId => !paidMemberships.has(playlistId))
      let sourceIndex = Infinity
      let sourceSlug: string | null = null
      for (const playlistId of paidMemberIds) {
        const candidate = eligiblePlaylists.get(playlistId)
        if (candidate && candidate.index < sourceIndex) {
          sourceIndex = candidate.index
          sourceSlug = candidate.slug
        }
      }
      const songOwner = songOwnerById.get(id)
      const ownsSong = viewer.id !== null && songOwner === viewer.id
      return [
        id,
        {
          is_paid: paidMemberIds.length > 0,
          requires_login: requiresLogin,
          login_restricted: requiresLogin,
          login_required: viewer.id === null && requiresLogin,
          can_play:
            viewer.isOwner ||
            ownsSong ||
            ((!requiresLogin || viewer.id !== null) && (
              hasFreeMembership || paidMemberIds.some(playlistId => purchases.has(playlistId) || ownedPlaylists.has(playlistId))
            )),
          unlock_slug: sourceSlug,
        },
      ]
    })
  )
}

function redactLockedPaidSong(song: Song): Song {
  const playbackBlocked = song.can_play === false
  if (!song.is_paid || !playbackBlocked) return song
  return {
    ...song,
    title: song.login_required ? "Sign in to listen" : lockedSongTitle(song.id),
    author: "",
    song_path: "",
    image_path: "",
    tags: [],
    unlock_slug: null,
  }
}

export async function withSongAccess(songs: Song[]): Promise<Song[]> {
  try {
    const access = await getSongAccess(
      songs.map(song => String(song.id)),
      await getViewer()
    )
    const accessibleSongs = songs.map(song => ({ ...song, id: String(song.id), ...access.get(String(song.id)) }))
    return accessibleSongs.map(redactLockedPaidSong)
  } catch (error) {
    if (isSupabaseGatewayUnauthorized(error)) logSupabaseServiceRoleRejected()
    if (!isCommerceSchemaMissing(error) && !isSupabaseGatewayUnauthorized(error)) throw error
    // Fail closed while commerce tables are being installed so no unknown paid metadata is sent.
    return songs.map(song => ({
      ...song,
      id: String(song.id),
      title: "Track unavailable",
      author: "",
      song_path: "",
      image_path: "",
      tags: [],
      can_play: false,
      access_unavailable: true,
    }))
  }
}

export async function applyPlaylistSongAccess(
  playlistId: string,
  songs: Song[],
  viewer: { id: string | null; isOwner: boolean },
  canManage = false,
): Promise<Song[]> {
  if (!songs.length) return songs
  const ids = songs.map(song => Number(song.id))
  const [settings, purchases, songOwners] = await Promise.all([
    admin.from("19_song_access").select("playlist_id,song_id,is_paid,requires_login").in("song_id", ids),
    purchasedPlaylists(viewer.id),
    admin.from("19_songs").select("id,user_id").in("id", ids),
  ])
  if (settings.error) throw settings.error
  if (songOwners.error) throw songOwners.error
  const rows = new Map((settings.data ?? []).filter(row => row.playlist_id === playlistId).map(row => [String(row.song_id), row]))
  const loginSongIds = new Set((settings.data ?? []).filter(row => row.requires_login).map(row => String(row.song_id)))
  const songOwnerById = new Map((songOwners.data ?? []).map(song => [String(song.id), song.user_id]))
  const purchased = viewer.isOwner || canManage || purchases.has(playlistId)
  return songs.map(song => {
    const songId = String(song.id)
    const setting = rows.get(songId)
    const paid = Boolean(setting?.is_paid)
    const requiresLogin = loginSongIds.has(songId)
    const songOwner = songOwnerById.get(songId)
    const ownsSong = viewer.id !== null && songOwner === viewer.id
    return {
      ...song,
      is_paid: paid,
      requires_login: Boolean(setting?.requires_login),
      login_restricted: requiresLogin,
      login_required: requiresLogin && viewer.id === null,
      can_play: viewer.isOwner || canManage || ownsSong || ((!requiresLogin || viewer.id !== null) && (!paid || purchased)),
      unlock_slug: paid && !purchased ? null : song.unlock_slug,
    }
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
