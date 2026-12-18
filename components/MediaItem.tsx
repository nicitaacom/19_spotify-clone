"use client"

import Link from "next/link"
import { FiEdit2, FiList, FiUser } from "react-icons/fi"
import { FaPause, FaPlay } from "react-icons/fa"
import { twMerge } from "tailwind-merge"

import { getSupabasePublicUrl } from "@/libs/helpers"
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
  playFromRow?: boolean
}

function useMediaItemPlayback(data: Song, playFromRow: boolean, onClick?: MediaItemProps["onClick"]) {
  const player = usePlayer()
  const songId = String(data.id)
  const isActive = player.activeId === songId
  const lockedPaid = data.is_paid === true && data.can_play === false
  const showPlaybackIcon = playFromRow && !data.access_unavailable && (data.can_play ?? true)
  const isPlayingFromRow = playFromRow && isActive && player.isPlaying
  const playbackAction = isPlayingFromRow ? "Pause" : "Play"
  const action = data.access_unavailable ? "Unavailable" : data.can_play === false ? "Unlock" : playbackAction
  const playLabel = `${action} ${lockedPaid ? "paid track" : data.title}`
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

  return { isActive, isPlayingFromRow, lockedPaid, showPlaybackIcon, playLabel, handleClick }
}

const MediaItem: React.FC<MediaItemProps> = ({ data, onClick, size = 48, titleClassName, playlists = [], onPlaylistClick, matchedTags = [], songHref = "", onEdit, showMetadataIcons = false, editIconSize = 22, compactOnMobile = false, playFromRow = false }) => {
  const imageUrl = getSupabasePublicUrl("images", data?.image_path)
  const { isActive, isPlayingFromRow, lockedPaid, showPlaybackIcon, playLabel, handleClick } = useMediaItemPlayback(data, playFromRow, onClick)

  const href = songHref || (playlists[0]
    ? `/playlists/${encodeURIComponent(playlists[0].slug)}?songId=${encodeURIComponent(data.id)}`
    : "")
  const titleClass = twMerge("truncate text-white", isActive && "text-neon", titleClassName)

  const title = lockedPaid
    ? <span className="inline-block max-w-full truncate pr-3 align-bottom blur-sm">{data.title}</span>
    : data.title

  return (
    <div
      role={playFromRow ? undefined : "button"}
      tabIndex={playFromRow ? undefined : -1}
      aria-label={playFromRow ? undefined : playLabel}
      onClick={playFromRow ? undefined : handleClick}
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
      {playFromRow && (
        <button
          type="button"
          aria-label={playLabel}
          className="peer absolute inset-0 z-10 rounded-md focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-neon"
          onClick={handleClick}
          onKeyDown={event => {
            if (event.code === "Space") event.stopPropagation()
          }}
        />
      )}
      <div style={{ width: size, height: size }} className={twMerge("relative shrink-0 overflow-hidden rounded-md", compactOnMobile && "max-md:!h-9 max-md:!w-9", playFromRow && "peer-hover:[&>span]:opacity-100 peer-focus-visible:[&>span]:opacity-100")}>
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
        {showPlaybackIcon && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center bg-black/50 text-white opacity-0 transition-opacity">
            {isPlayingFromRow ? <FaPause size={15} /> : <FaPlay size={15} />}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-y-1 overflow-hidden">
        {href && !playFromRow ? (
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
              className={twMerge("flex min-w-0 max-w-64 shrink items-center gap-1 text-neon hover:underline", playFromRow && "relative z-20")}>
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
          className={twMerge("edit-icon-button ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-md", playFromRow && "relative z-20")}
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
