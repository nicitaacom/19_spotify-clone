const songUrlByUserSong = new Map<string, { url: string; expiresAt: number }>()
export const SONG_AUDIO_REPLACED_EVENT = "song-audio-replaced"

export function invalidateSongPlayUrl(songId: string) {
  for (const key of Array.from(songUrlByUserSong.keys())) {
    if (key.endsWith(`:${songId}`)) songUrlByUserSong.delete(key)
  }

  window.dispatchEvent(new CustomEvent(SONG_AUDIO_REPLACED_EVENT, { detail: songId }))
}

export function readCachedSongPlayUrl(key: string) {
  return songUrlByUserSong.get(key)
}

export function cacheSongPlayUrl(key: string, url: string, expiresAt: number) {
  songUrlByUserSong.set(key, { url, expiresAt })
}
