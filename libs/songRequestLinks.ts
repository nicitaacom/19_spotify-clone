export const songSuggestionsLink = { href: "/song-suggestions", label: "Song Suggestions" }
export const suggestSongLink = { href: "/suggest-a-song", label: "Suggest a song" }

export function getSongRequestLink(isOwner: boolean, user: { is_anonymous?: boolean } | null) {
  return !isOwner && user && !user.is_anonymous ? suggestSongLink : songSuggestionsLink
}
