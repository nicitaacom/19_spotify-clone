const lockedSongTitles = [
  "Please pay instead of trying to hack",
  "Do not inspect code",
  "Do not inspect",
  "Please pay for this song",
  "Come back when you have paid",
  "Only for those who paid",
  "Title unavailable",
  "Please pay",
  "Pay, then listen",
  "Unlock this song to listen",
  "This song is for paid listeners",
  "Purchase required",
  "Pay to reveal this title",
  "This track is locked",
  "Unlock the playlist first",
  "Listen after purchasing",
  "The title is hidden for now",
  "A paid track is waiting here",
  "Purchase this playlist to listen",
  "This song needs a purchase",
] as const

export function lockedSongTitle(songId: string): string {
  let index = 0
  for (const character of songId) index = (index * 31 + character.charCodeAt(0)) % lockedSongTitles.length
  return lockedSongTitles[index]
}
