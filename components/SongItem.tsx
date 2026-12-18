"use client"

import { AiOutlineLoading3Quarters } from "react-icons/ai"
import { twMerge } from "tailwind-merge"

import { getSupabasePublicUrl } from "@/libs/helpers"
import useOwnerStore from "@/hooks/useOwnerStore"
import usePlayer from "@/hooks/usePlayer"
import { Song } from "@/types"
import CoverImage from "@/components/CoverImage"
import LockedArtwork from "@/components/LockedArtwork"

import AddToPlaylistButton from "./AddToPlaylistButton"
import DeleteSongButton from "./DeleteSongButton"
import LikeButton from "./LikeButton"
import PlayButton from "./PlayButton"

interface SongItemProps {
  data: Song
  onPlay?: (id: string) => void
  onAddToPlaylist?: (song: Song) => void
  onLike?: (songId: string, isLiked: boolean) => void
  className?: string
  priority?: boolean
}

const SongItem: React.FC<SongItemProps> = ({ data, onPlay, onAddToPlaylist, onLike, className, priority = false }) => {
  const imagePath = getSupabasePublicUrl("images", data?.image_path)
  const { isOwner } = useOwnerStore()
  const { activeId, isLoading: playerIsLoading, isPlaying: playerIsPlaying } = usePlayer()
  const isLoading = activeId === data.id && playerIsLoading
  const isPlaying = activeId === data.id && playerIsPlaying
  const lockedPaid = data.is_paid === true && data.can_play === false
  const handlePlay = () => onPlay?.(data.id)

  return (
    <div
      role="button"
      tabIndex={-1}
      onClick={handlePlay}
      className={twMerge(
        `group relative flex flex-col overflow-hidden rounded-xl border border-white/5 bg-surface
        transition-colors duration-200 hover:border-neon/40 hover:bg-elevated
        focus:outline-none focus-visible:ring-1 focus-visible:ring-neon/40`,
        className,
      )}>

      {/* Image */}
      <div className="catalog-cover relative aspect-[4/3] w-full overflow-hidden">
        {lockedPaid ? (
          <LockedArtwork className="absolute inset-0 text-4xl" />
        ) : (
          <CoverImage
            className="object-cover"
            src={imagePath}
            fill
            sizes="(min-width: 1280px) 14vw, (min-width: 1024px) 20vw, (min-width: 640px) 25vw, 50vw"
            alt={data.title}
            priority={priority}
          />
        )}

        {!lockedPaid && <div className="absolute inset-0 bg-gradient-to-t from-neutral-900 via-neutral-900/20 to-transparent" />}

        {/* Top-left SONG badge */}
        <div className="absolute left-2 top-2">
          <span className="rounded-full bg-black/80 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-widest text-neutral-300">
            {data.access_unavailable ? "Unavailable" : lockedPaid ? "Paid" : data.is_paid ? "Unlocked" : "Song"}
          </span>
        </div>

        {/* Top-right action buttons */}
        <div className="absolute right-2 top-2 flex items-center gap-1">
          <span onClick={e => e.stopPropagation()}>
            <LikeButton
              songId={data.id}
              size={14}
              onToggle={isLiked => onLike?.(data.id, isLiked)}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/80"
            />
          </span>
          <span onClick={e => e.stopPropagation()}>
            <AddToPlaylistButton
              song={data}
              onClick={onAddToPlaylist}
              size={14}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/80 text-neutral-200 transition-colors hover:text-white"
            />
          </span>
          {isOwner && (
            <span onClick={e => e.stopPropagation()}>
              <DeleteSongButton
                song={data}
                size={14}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-black/80 text-neutral-200 transition-colors hover:text-red-400"
              />
            </span>
          )}
        </div>

        {/* Centered play button */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          {isLoading ? (
            <div className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full bg-neon text-black">
              <AiOutlineLoading3Quarters size={20} className="animate-spin" />
            </div>
          ) : (
            <PlayButton
              onClick={handlePlay}
              isPlaying={isPlaying}
              isPaid={Boolean(data.is_paid)}
              size={isPlaying ? 28 : 18}
              className="pointer-events-auto h-12 w-12 p-0"
            />
          )}
        </div>
      </div>

      {/* Info */}
      <div className="px-2 py-1.5">
        <p className={twMerge("truncate text-[11px] font-semibold text-white", isPlaying && "text-neon")}>
          {lockedPaid ? <span className="inline-block max-w-full truncate pr-3 align-bottom blur-sm">{data.title}</span> : data.title}
        </p>
        <p className="truncate text-[10px] text-neutral-500">{lockedPaid ? "Paid track" : data.author}</p>
      </div>
    </div>
  )
}

export default SongItem
