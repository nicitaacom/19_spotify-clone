import "server-only"
import { cache } from "react"

import { getUserSongPlaylists } from "@/actions/playlists"
import { isOwnerId } from "@/libs/getOwnerIds"
import { createServerComponentClient } from "@/libs/supabaseServer"
import type { Song } from "@/types"

const getEditorCatalog = cache(async () => {
  const supabase = await createServerComponentClient()
  const catalog: { id: string | number; title: string; author: string; tags: string[] | null }[] = []
  const pageSize = 1000

  for (let start = 0; ; start += pageSize) {
    const { data, error } = await supabase.from("19_songs").select("id,title,author,tags").order("id").range(start, start + pageSize - 1)
    if (error) throw error
    catalog.push(...(data ?? []))
    if (!data || data.length < pageSize) break
  }

  return catalog
})

// Load editor data with the list, so opening the editor needs no extra requests.
export async function withSongEditContexts(songs: Song[]): Promise<Song[]> {
  if (!songs.length) return songs

  try {
    const supabase = await createServerComponentClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return songs
    const catalog = await getEditorCatalog()
    const key = (title: string, author: string) => JSON.stringify([title.toLowerCase(), author.toLowerCase()])
    const wanted = new Set(songs.map(song => key(song.title, song.author)))
    const catalogById = new Map(catalog.map(song => [String(song.id), song]))
    const relatedByKey = new Map<string, typeof catalog>()

    for (const item of catalog) {
      const itemKey = key(item.title, item.author)
      if (!wanted.has(itemKey)) continue
      const group = relatedByKey.get(itemKey) ?? []
      group.push(item)
      relatedByKey.set(itemKey, group)
    }

    const related = Array.from(relatedByKey.values()).flat()
    const ids = Array.from(new Set([...songs.map(song => String(song.id)), ...related.map(song => String(song.id))]))
    const bySong = await getUserSongPlaylists(ids)
    const playlistIds = Array.from(new Set(Object.values(bySong).flat().map(playlist => playlist.id)))
    const { data: playlists, error } = playlistIds.length
      ? await supabase.from("19_playlists").select("id,user_id").in("id", playlistIds)
      : { data: [], error: null }
    if (error) throw error
    const manageable = new Set((playlists ?? []).filter(playlist => playlist.user_id === user.id || (isOwnerId(user.id) && isOwnerId(playlist.user_id))).map(playlist => String(playlist.id)))
    return songs.map(song => {
      const id = String(song.id)
      const matching = (relatedByKey.get(key(song.title, song.author)) ?? []).filter(item => {
        const itemId = String(item.id)
        return itemId !== id
      })
      const catalogSong = catalogById.get(id)
      return {
        ...song,
        tags: song.tags ?? catalogSong?.tags ?? undefined,
        edit_context: {
          playlists: (bySong[id] ?? []).map(playlist => ({ ...playlist, canRemove: manageable.has(playlist.id) })),
          similarSongs: matching.map(item => ({ id: String(item.id), playlists: bySong[String(item.id)] ?? [] })),
        },
      }
    })
  } catch (error) {
    console.error("Could not prepare song editor data:", error)
    return songs
  }
}
