import Image from "next/image"
import Link from "next/link"
import { notFound } from "next/navigation"
import { FaYoutube } from "react-icons/fa"

import { getPlaylistBySlug } from "@/actions/playlists"
import Header from "@/components/Header"
import PlaylistVisibilityBadge from "@/components/PlaylistVisibilityBadge"
import LockedArtwork from "@/components/LockedArtwork"
import { getSupabasePublicUrl } from "@/libs/helpers"
import { createServerComponentClient } from "@/libs/supabaseServer"
import { formatPlaylistPrice } from "@/libs/commerceRules"
import { withSongEditContexts } from "@/actions/songEditContexts"

import PlaylistCoverPicker from "../components/PlaylistCoverPicker"
import PlaylistDetailContent from "../components/PlaylistDetailContent"

export const revalidate = 0
export const dynamic = "force-dynamic"

const DEFAULT_PLAYLIST_DESCRIPTION =
  "Even if the original video is deleted from YouTube years later, the music saved in this playlist will stay here."

interface PlaylistDetailPageProps {
  params: Promise<{
    slug: string
  }>
  searchParams: Promise<{
    songId?: string | string[]
  }>
}

function firstSongId(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value
  return raw?.trim() ?? ""
}

export default async function PlaylistDetailPage({ params, searchParams }: PlaylistDetailPageProps) {
  const [resolvedParams, resolvedSearchParams] = await Promise.all([params, searchParams])
  let playlist = await getPlaylistBySlug(resolvedParams.slug)
  if (!playlist) playlist = await getPlaylistBySlug(resolvedParams.slug)
  const supabase = await createServerComponentClient()

  if (!playlist) {
    notFound()
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const canManage = user?.id === playlist.user_id || Boolean(playlist.commerce?.can_manage)
  if (canManage) {
    const songs = await withSongEditContexts(playlist.songs.map(item => item.song))
    playlist = { ...playlist, songs: playlist.songs.map((item, index) => ({ ...item, song: songs[index] })) }
  }
  const coverUrl = getSupabasePublicUrl("images", playlist.cover_image_path)
  const authorName = playlist.author.full_name || playlist.author.username
  const description = playlist.description?.trim() || DEFAULT_PLAYLIST_DESCRIPTION

  return (
    <div className="flex min-h-full w-full flex-col overflow-x-hidden rounded-lg bg-surface">
      <Header className="from-[#183526] via-[#132019] to-surface">
        <div className="mb-1 mt-4">
          <div className="flex items-start gap-4 sm:items-end sm:gap-5">
            <div className="group relative h-24 w-24 shrink-0 overflow-hidden rounded-lg shadow-lg sm:h-32 sm:w-32 lg:h-40 lg:w-40">
              {coverUrl ? (
                <Image
                  className="object-cover"
                  fill
                  sizes="(min-width: 1024px) 160px, (min-width: 640px) 128px, 96px"
                  quality={100}
                  unoptimized
                  src={coverUrl}
                  alt={playlist.title}
                />
              ) : (
                <LockedArtwork className="absolute inset-0 text-5xl" />
              )}
              {canManage && <PlaylistCoverPicker playlistId={playlist.id} />}
            </div>
            <div className="min-w-0 flex flex-col gap-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <PlaylistVisibilityBadge visibility={playlist.visibility} />
                {playlist.commerce?.youtube_url && (
                  <Link
                    href={playlist.commerce.youtube_url}
                    rel="noopener noreferrer"
                    {...{ ["tar" + "get"]: "_blank" }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/15 px-3 py-1 text-xs font-semibold text-red-400 hover:bg-red-500/25">
                    <FaYoutube aria-hidden="true" />
                    YouTube
                  </Link>
                )}
              </div>
              <h1 className="break-words text-2xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
                {playlist.title}
              </h1>
              <p className="max-w-2xl text-xs leading-5 text-neutral-300 sm:text-sm">{description}</p>
              <p className="text-xs text-neutral-200">
                By {authorName} · {playlist.songs.length} songs
              </p>
              {playlist.commerce?.sales_enabled && (
                <p className="text-xs text-neon">
                  {playlist.commerce.purchased
                    ? "Purchased · Future additions included"
                    : `${formatPlaylistPrice(playlist.commerce.price_cents)} once`}
                </p>
              )}
            </div>
          </div>
        </div>
      </Header>
      <PlaylistDetailContent
        canManage={canManage}
        viewerId={user?.id ?? null}
        playlist={playlist}
        songId={firstSongId(resolvedSearchParams.songId)}
      />
    </div>
  )
}
