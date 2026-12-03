"use client"

import Link from "next/link"
import { FiEdit2, FiList, FiUser } from "react-icons/fi"
import { twMerge } from "tailwind-merge"

import useLoadImage from "@/hooks/useLoadImage"
import { PlaylistOption, Song } from "@/types"
import usePlayer from "@/hooks/usePlayer"
import CoverImage from "@/components/CoverImage"
import LockedArtwork from "@/components/LockedArtwork"
import useOnPlay from "@/hooks/useOnPlay"

interface MediaItemProps {
  data: Song
  onClick?: (id: string) => void
  size?: number
  titleClassName?: string
  playlists?: Pick<PlaylistOption, "id" | "slug" | "title">[]
  onPlaylistClick?: () => void
  matchedTags?: string[]
  songHref?: string
  onEdit?: () => void
  showMetadataIcons?: boolean
  editIconSize?: number
  compactOnMobile?: boolean
}

const MediaItem: React.FC<MediaItemProps> = ({ data, onClick, size = 48, titleClassName, playlists = [], onPlaylistClick, matchedTags = [], songHref = "", onEdit, showMetadataIcons = false, editIconSize = 22, compactOnMobile = false }) => {
  const isActive = usePlayer(state => state.activeId === data.id)
  const imageUrl = useLoadImage(data)
  const lockedPaid = data.is_paid === true && data.can_play === false
  const playSong = useOnPlay([data])

  const handleClick = () => {
    if (onClick) {
      return onClick(data.id)
    }

    const player = usePlayer.getState()
    if (player.activeId === data.id) {
      if (!player.activeSong) {
        player.setActiveSong(data)
      }

      if (!player.isLoading) {
        player.requestPlaybackCommand(player.isPlaying ? "pause" : "play")
      }

      return
    }

    return playSong(data.id)
  }

  const href = songHref || (playlists[0]
    ? `/playlists/${encodeURIComponent(playlists[0].slug)}?songId=${encodeURIComponent(data.id)}`
    : "")
  const titleClass = twMerge("truncate text-white", isActive && "text-neon", titleClassName)

  const title = lockedPaid
    ? <span className="inline-block max-w-full truncate pr-3 align-bottom blur-sm">{data.title}</span>
    : data.title

  return (
    <div
      role="button"
      tabIndex={-1}
      aria-label={`${data.access_unavailable ? "Unavailable" : data.can_play === false ? "Unlock" : "Play"} ${lockedPaid ? "paid track" : data.title}`}
      onClick={handleClick}
      className={twMerge(`
        relative
        flex 
        items-center 
        gap-x-3 
        cursor-pointer 
        hover:bg-elevated/80
        w-full 
        p-2 
        rounded-md
        overflow-hidden
        outline-none
      `, compactOnMobile && "max-md:gap-x-2 max-md:p-1")}>
      <div style={{ width: size, height: size }} className={twMerge("relative shrink-0 overflow-hidden rounded-md", compactOnMobile && "max-md:!h-9 max-md:!w-9")}>
        {lockedPaid ? (
          <LockedArtwork className="absolute inset-0 text-xl" />
        ) : (
          <CoverImage
            fill
            sizes={compactOnMobile ? `(max-width: 767px) 36px, ${size}px` : `${size}px`}
            src={imageUrl}
            alt="MediaItem"
            className="object-cover"
          />
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-y-1 overflow-hidden">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()} className={twMerge(titleClass, "hover:underline")}>
            {title}
          </a>
        ) : (
          <p className={titleClass}>{title}</p>
        )}
        <div className="flex w-full min-w-0 items-center gap-x-2 text-sm">
          <p className="flex min-w-0 shrink items-center gap-1 text-neutral-400">
            {showMetadataIcons && <FiUser aria-hidden="true" className="shrink-0" />}
            <span className="truncate">{lockedPaid ? "Paid track" : `${data.author}${data.access_unavailable ? " · Unavailable" : data.can_play === false ? " · Locked" : ""}`}</span>
          </p>
          {matchedTags.map(tag => (
            <span key={tag} title={tag} className="max-w-28 shrink-0 truncate rounded-full border border-neon/40 bg-neon/10 px-1.5 text-[11px] leading-5 text-neon">
              {tag}
            </span>
          ))}
          {playlists.map(playlist => (
            <Link
              key={playlist.id}
              href={`/playlists/${playlist.slug}`}
              prefetch={false}
              title={playlist.title}
              onClick={event => {
                event.stopPropagation()
                onPlaylistClick?.()
              }}
              className="flex min-w-0 max-w-64 shrink items-center gap-1 text-neon hover:underline">
              {showMetadataIcons && <FiList aria-hidden="true" className="shrink-0" />}
              <span className="truncate">{playlist.title}</span>
            </Link>
          ))}
        </div>
      </div>
      {onEdit && (
        <button
          type="button"
          aria-label={`Edit ${data.title}`}
          className="edit-icon-button ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-md"
          onClick={event => {
            event.stopPropagation()
            onEdit()
          }}>
          <FiEdit2 size={editIconSize} />
        </button>
      )}
    </div>
  )
}

export default MediaItem
