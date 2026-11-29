import Link from "next/link"

export const suggestSongLink = { href: "/suggest-a-song", label: "Suggest a song" }

export default function SuggestSongLink({ isOwner, onClick }: { isOwner: boolean; onClick?: () => void }) {
  if (isOwner) return null
  return (
    <Link href={suggestSongLink.href} onClick={onClick} className="w-fit shrink-0 text-sm font-medium text-neon underline-offset-4 hover:underline md:hidden">
      {suggestSongLink.label}
    </Link>
  )
}
