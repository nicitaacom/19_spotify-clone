"use client"

import { usePathname } from "next/navigation"
import { useMemo } from "react"
import { HiHome } from "react-icons/hi"
import { BiSearch } from "react-icons/bi"
import { FiInbox, FiPlusCircle } from "react-icons/fi"
import { TbPlaylist, TbWaveSine } from "react-icons/tb"
import { MdCompress, MdMusicNote, MdSurroundSound } from "react-icons/md"
import { twMerge } from "tailwind-merge"

import Box from "./Box"
import SidebarItem from "./SidebarItem"
import Library from "./Library"
import { suggestSongLink } from "./SuggestSongLink"
import { Song } from "@/types"
import usePlayer from "@/hooks/usePlayer"
import useIsIframeAuth from "@/hooks/useIsIframeAuth"
import { useSyncOwnerStore } from "@/hooks/useSyncOwnerStore"
import { useUser } from "@/hooks/useUser"

interface SidebarProps {
  children: React.ReactNode
  songs: Song[]
  isOwner: boolean
}

const Sidebar: React.FC<SidebarProps> = ({ children, songs, isOwner }) => {
  const pathname = usePathname()
  const hasActiveSong = usePlayer(state => Boolean(state.activeId))
  const { user } = useUser()
  const canSuggest = !isOwner && Boolean(user && !user.is_anonymous)
  // inside another site's iframe (outreach-tool's music panel, 24rem wide) the frame itself is the card:
  // no gap above / below / beside the content, no rounded corner - see TODO 2026-11-02_at_16-45
  const isIframe = useIsIframeAuth()

  useSyncOwnerStore(isOwner)

  const routes = useMemo(
    () => [
      {
        icon: HiHome,
        label: "Home",
        active: pathname === "/",
        href: "/",
      },
      {
        icon: BiSearch,
        label: "Search",
        active: pathname.startsWith("/search"),
        href: "/search",
      },
      ...(canSuggest ? [{
        icon: FiPlusCircle,
        ...suggestSongLink,
        active: pathname === suggestSongLink.href,
      }] : []),
      {
        icon: TbPlaylist,
        label: "Playlists",
        active: pathname.startsWith("/playlists"),
        href: "/playlists",
      },
      ...(isOwner
        ? [
            {
              icon: MdMusicNote,
              label: "My Songs",
              active: pathname.startsWith("/my-songs"),
              href: "/my-songs",
            },
            {
              icon: FiInbox,
              label: "Song Suggestions",
              active: pathname === "/song-suggestions",
              href: "/song-suggestions",
            },
          ]
        : []),
      {
        icon: TbWaveSine,
        label: "Slow & Reverb",
        active: pathname.startsWith("/slow-and-reverb"),
        href: "/slow-and-reverb",
      },
      {
        icon: MdSurroundSound,
        label: "8D Generator",
        active: pathname.startsWith("/8d-generator"),
        href: "/8d-generator",
      },
      {
        icon: MdCompress,
        label: "Compress File",
        active: pathname.startsWith("/compress-file"),
        href: "/compress-file",
      },
    ],
    [pathname, isOwner, canSuggest],
  )

  return (
    <div className={twMerge("site-shell flex h-full", hasActiveSong && "pb-[var(--player-height)]")} data-iframe={isIframe ? "" : undefined}>
      <div className="hidden h-full w-[var(--sidebar-width)] shrink-0 flex-col gap-y-[var(--shell-gap)] border-r border-white/5 bg-dark-base p-[var(--shell-gap)] md:flex">
        <Box>
          <div className="flex flex-col gap-y-4 px-5 py-4">
            {routes.map(item => (
              <SidebarItem key={item.label} {...item} />
            ))}
          </div>
        </Box>
        <Box className="hide-scrollbar h-full">
          <Library songs={songs} />
        </Box>
      </div>
      <main
        className={twMerge(
          // pl-2 below md: no sidebar there to hold the left gap, so the card touched the left screen edge
          "relative z-10 h-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden scrollbar rounded-lg p-[var(--shell-gap)] md:pl-0",
          isIframe && "rounded-none p-0 md:p-0",
        )}>
        <div className="site-workspace">{children}</div>
      </main>
    </div>
  )
}

export default Sidebar
