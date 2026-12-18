"use client"

import Link from "next/link"

import { useUser } from "@/app/providers/UserProvider"
import { getSongRequestLink } from "@/libs/songRequestLinks"

export default function SongRequestLink({ isOwner, onClick }: { isOwner: boolean; onClick?: () => void }) {
  const { user } = useUser()
  const { href, label } = getSongRequestLink(isOwner, user)
  return (
    <Link href={href} onClick={onClick} className="w-fit shrink-0 text-sm font-medium text-neon underline-offset-4 hover:underline md:hidden">
      {label}
    </Link>
  )
}
