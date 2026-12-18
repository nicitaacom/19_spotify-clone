"use client"

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { FiEdit2, FiLock, FiMenu, FiPause, FiPlay, FiSearch, FiShuffle, FiUnlock } from "react-icons/fi"
import { MdLogin } from "react-icons/md"
import { RiGooglePlayLine } from "react-icons/ri"
import { TbPlaylistX } from "react-icons/tb"
import { PlaylistDetail, PlaylistSongWithSong, Song } from "@/types"
import useOnPlay from "@/hooks/useOnPlay"
import usePlayer from "@/hooks/usePlayer"
import useEditSongModal from "@/hooks/useEditSongModal"
import useSuggestSongModal from "@/hooks/useSuggestSongModal"
import useOwnerStore from "@/hooks/useOwnerStore"
import useDeletedSongs from "@/hooks/useDeletedSongs"
import MediaItem from "@/components/MediaItem"
import LikeButton from "@/components/LikeButton"
import AddToPlaylistButton from "@/components/AddToPlaylistButton"
import DownloadSongButton from "@/components/DownloadSongButton"
import Button from "@/components/Button"
import Input from "@/components/Input"
import Modal from "@/components/Modal"
import EmbedSnippet from "@/components/EmbedSnippet"
import SupportLink from "@/components/SupportLink"
import DeleteSongButton from "@/components/DeleteSongButton"
import { formatPlaylistPrice } from "@/libs/commerceRules"
import { errorText, httpErrorMessage } from "@/libs/errorText"
import PlaylistEditor from "./PlaylistEditor"
import DeletePlaylistButton from "./DeletePlaylistButton"
import PlaylistPurchasePanel from "./PlaylistPurchasePanel"

type DragPreview = { songId: string; destination: number }
type ActiveDrag = { songId: string; source: number; pointerId: number; startY: number; moved: boolean; initialOrder: PlaylistSongWithSong[] }

const trackActionIconSize = 20

function isAdminUnlocked(song: Song, canManage: boolean) {
  const playbackBlocked = song.can_play === false
  return canManage && song.is_paid === true && !playbackBlocked && !song.access_unavailable
}

function AccessBadge({ song, canManage }: { song: Song; canManage: boolean }) {
  const locked = song.can_play === false
  const adminUnlock = isAdminUnlocked(song, canManage)
  let label = "Free"

  if (song.access_unavailable) label = "Unavailable"
  else if (locked && song.login_required) label = "Sign in"
  else if (locked && song.is_paid) label = "Paid"
  else if (locked) label = "Unavailable"
  else if (adminUnlock) label = "UNLOCKED - ADMIN"
  else if (song.is_paid) label = "Unlocked"

  const open = label === "Free" || label === "Unlocked" || adminUnlock
  const Icon = label === "Sign in" ? MdLogin : open ? FiUnlock : FiLock

  return (
    // the word shows from sm up - on a phone the lock icon and the colour show it, and the song title gets the room
    <span title={label} aria-label={label} className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-2 text-xs font-medium sm:px-2.5 ${
        adminUnlock ? "border-sky-400/40 bg-sky-500/15 text-sky-100"
          : open ? "border-neon/30 bg-neon/10 text-neon"
          : label === "Paid" ? "border-amber-400/30 bg-amber-500/10 text-amber-200"
          : "border-white/10 bg-white/5 text-neutral-400"
      }`}>
      <Icon size={12} />
      <span className="hidden sm:inline">{label}</span>
    </span>
  )
}

function PlaylistTrackRow({ item, index, playlistTitle, playlistSlug, canManage, canDeleteSong, canEditSong, canReorder, removing, dropEdge, isDragging, onPlay, onEdit, onSuggest, onRemove, onDeleted, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onMove }: {
  item: PlaylistSongWithSong
  index: number
  playlistTitle: string
  playlistSlug: string
  canManage: boolean
  canDeleteSong: boolean
  canEditSong: boolean
  canReorder: boolean
  removing: boolean
  dropEdge: "top" | "bottom" | null
  isDragging: boolean
  onPlay: (id: string) => void
  onEdit: (song: Song) => void
  onSuggest?: (song: Song) => void
  onRemove: (song: Song) => void
  onDeleted: (songId: string) => void
  onPointerDown: (event: PointerEvent<HTMLButtonElement>, songId: string) => void
  onPointerMove: (event: PointerEvent<HTMLButtonElement>) => void
  onPointerUp: (event: PointerEvent<HTMLButtonElement>) => void
  onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => void
  onMove: (songId: string, direction: number) => void
}) {
  const adminUnlock = isAdminUnlocked(item.song, canManage)
  const player = usePlayer()
  const isPlaying = player.activeId === item.song.id && player.isPlaying

  return (
    <div className={`playlist-track group relative rounded-md border py-0.5 ${
        isDragging
          ? "border-white/20 bg-elevated"
          : adminUnlock
            ? "border-sky-400/30 bg-sky-500/10 hover:border-sky-300/50 hover:bg-sky-500/15"
            : "border-transparent hover:border-white/5 hover:bg-elevated"
      }`}>
      {dropEdge && <span aria-hidden="true" className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-neon ${dropEdge === "top" ? "top-0" : "bottom-0"}`} />}
      <div className="flex min-w-0 items-center gap-1 sm:gap-3">
        {canManage && (
          <button type="button" disabled={!canReorder} aria-label={`Reorder ${item.song.title}`}
            aria-keyshortcuts="ArrowUp ArrowDown"
            title="Drag to reorder, or use the arrow keys"
            onPointerDown={event => onPointerDown(event, item.song_id)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onLostPointerCapture={onPointerCancel}
            onKeyDown={event => {
              const reorderArrow = !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && (event.key === "ArrowUp" || event.key === "ArrowDown")
              if (!reorderArrow) return
              event.preventDefault()
              onMove(item.song_id, event.key === "ArrowUp" ? -1 : 1)
            }}
            className="grid h-10 w-10 place-items-center rounded text-neutral-400 transition-colors focus-visible:outline-neon sm:h-8 sm:w-8 shrink-0 touch-none cursor-grab text-neutral-500 hover:text-white active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-30">
            <FiMenu size={16} />
          </button>
        )}
        <span className="hidden w-6 shrink-0 text-center text-xs text-neutral-500 sm:block">{index + 1}</span>
        <div className="min-w-0 flex-1">
          <MediaItem data={item.song} onClick={onPlay} size={36} songHref={`/playlists/${encodeURIComponent(playlistSlug)}?songId=${encodeURIComponent(item.song.id)}`} titleClassName={adminUnlock ? "text-sky-100" : undefined} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1">
        <AccessBadge song={item.song} canManage={canManage} />
        {(item.song.login_restricted || item.song.requires_login || item.song.login_required) && (
          <span title="Sign-in required to listen" aria-label="Sign-in required to listen" className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-amber-400/30 bg-amber-500/10 px-2 text-xs font-medium text-amber-200">
            <MdLogin size={12} aria-hidden="true" />
            <span className="hidden sm:inline">Login required</span>
          </span>
        )}
      </div>
      <div className="playlist-track-actions">
        {item.song.is_paid && !item.song.access_unavailable && (
          <button type="button" onClick={() => onPlay(item.song.id)}
            aria-label={`${isPlaying ? "Pause" : "Play"} ${item.song.title}`} title={isPlaying ? "Pause song" : "Play paid song"}
            className="grid h-10 w-10 place-items-center rounded text-neutral-400 transition-colors focus-visible:outline-neon sm:h-8 sm:w-8 hover:bg-neon/10 hover:text-neon">
            {isPlaying ? <FiPause size={trackActionIconSize} /> : <RiGooglePlayLine size={trackActionIconSize} />}
          </button>
        )}
        {canEditSong && (
          <button type="button" onClick={() => onEdit(item.song)} aria-label={`Edit ${item.song.title}`}
            className="grid h-10 w-10 place-items-center rounded text-neutral-400 transition-colors focus-visible:outline-neon sm:h-8 sm:w-8 edit-icon-button">
            <FiEdit2 size={trackActionIconSize} />
          </button>
        )}
        {!canEditSong && onSuggest && (
          <button type="button" onClick={() => onSuggest(item.song)} aria-label={`Suggest edit for ${item.song.title}`}
            className="grid h-10 w-10 place-items-center rounded text-neutral-400 transition-colors focus-visible:outline-neon sm:h-8 sm:w-8 edit-icon-button">
            <FiEdit2 size={trackActionIconSize} />
          </button>
        )}
        {canManage && (
          <button type="button" disabled={removing} onClick={() => onRemove(item.song)}
            aria-label={`Remove ${item.song.title} from playlist`} title="Remove from playlist"
            className="grid h-10 w-10 place-items-center rounded text-neutral-400 transition-colors focus-visible:outline-neon sm:h-8 sm:w-8 hover:bg-red-400/10 disabled:opacity-40">
            <TbPlaylistX size={trackActionIconSize} className="text-danger/60" />
          </button>
        )}
        {canManage && canDeleteSong && (
          <DeleteSongButton song={item.song} disabled={removing} onDeleted={onDeleted} ariaLabel={`Permanently delete ${item.song.title}`}
            size={trackActionIconSize} className="grid h-10 w-10 place-items-center rounded text-neutral-400 transition-colors focus-visible:outline-neon sm:h-8 sm:w-8 text-red-400 hover:bg-red-400/10 hover:text-red-300 disabled:opacity-40" />
        )}
        <LikeButton songId={item.song.id} size={trackActionIconSize} className="grid h-10 w-10 place-items-center rounded text-neutral-400 transition-colors focus-visible:outline-neon sm:h-8 sm:w-8 hover:bg-red-400/10" />
        <AddToPlaylistButton song={item.song} size={trackActionIconSize} className="grid h-10 w-10 place-items-center rounded text-neutral-400 transition-colors focus-visible:outline-neon sm:h-8 sm:w-8 hover:bg-neon/10 hover:text-neon" />
        <DownloadSongButton song={item.song} playlistTitle={playlistTitle} iconSize={trackActionIconSize} className="grid h-10 w-10 place-items-center rounded text-neutral-400 transition-colors focus-visible:outline-neon sm:h-8 sm:w-8 hover:bg-neon/10 hover:text-neon disabled:cursor-not-allowed disabled:opacity-40" />
      </div>
    </div>
  )
}

function usePlaylistOrderSync(orderedSongs: PlaylistSongWithSong[], playlistId: string) {
  const playlistOrderKey = orderedSongs.map(item => item.song_id).join("\0")
  const seenPlaylistOrderKey = useRef(playlistOrderKey)

  useEffect(() => {
    if (seenPlaylistOrderKey.current === playlistOrderKey) return
    seenPlaylistOrderKey.current = playlistOrderKey
    const player = usePlayer.getState()
    if (player.sourcePlaylistId !== playlistId) return
    const songsById = new Map(player.songs.map(song => [String(song.id), song]))
    const nextSongs: Song[] = []

    for (const item of orderedSongs) {
      const song = songsById.get(String(item.song_id))
      if (song) nextSongs.push(song)
    }

    const nextIds = nextSongs.map(song => String(song.id))
    const sameOrder = nextIds.length === player.ids.length && nextIds.every((id, index) => id === player.ids[index])
    if (!sameOrder) usePlayer.setState({ songs: nextSongs, ids: nextIds })
  }, [orderedSongs, playlistId, playlistOrderKey])
}

function rememberPlaylistSong(playlistId: string, songId: string) {
  const url = new URL(window.location.href)
  const historyState = window.history.state
  const playlistSong = `${playlistId}:${songId}`
  const currentSongId = url.searchParams.get("songId")
  if (currentSongId === songId && historyState?.playlistSong === playlistSong) return
  url.searchParams.set("songId", songId)
  // Keep the address and history marker together without triggering a Next navigation.
  History.prototype.replaceState.call(window.history, { ...historyState, playlistSong }, "", `${url.pathname}${url.search}${url.hash}`)
}

function isReloadedSongLink(songId: string) {
  const [navigation] = (window.performance.getEntriesByType?.("navigation") ?? []) as PerformanceNavigationTiming[]
  if (navigation?.type !== "reload") return false
  const initialUrl = new URL(navigation.name)
  const initialSongId = initialUrl.searchParams.get("songId")
  return initialUrl.pathname === window.location.pathname && initialSongId === songId
}

function usePlaylistSongQuery(
  activeId: string | undefined,
  sourcePlaylistId: string | undefined,
  playlistId: string,
  queue: Song[],
  songId: string,
  deletedIds: ReadonlySet<string>,
  onPlay: (id: string, autoplay?: boolean) => Promise<void>,
) {
  const playedQueryId = useRef("")

  useEffect(() => {
    if (sourcePlaylistId !== playlistId) return
    const id = String(activeId ?? "")
    if (!id || !queue.some(song => String(song.id) === id)) return
    rememberPlaylistSong(playlistId, id)
  }, [activeId, playlistId, queue, sourcePlaylistId])

  useEffect(() => {
    const id = songId.trim()
    if (!id || deletedIds.has(id)) return
    const player = usePlayer.getState()
    if (player.activeId && player.sourcePlaylistId === playlistId) return
    if (playedQueryId.current === id) return
    if (window.history.state?.playlistSong === `${playlistId}:${id}`) return
    if (isReloadedSongLink(id)) return
    playedQueryId.current = id
    const inPlaylist = queue.some(song => String(song.id) === id)

    if (!inPlaylist) {
      toast.error(`Song ${id} is not in this playlist.`)
      return
    }

    rememberPlaylistSong(playlistId, id)
    void onPlay(id, false)
  }, [activeId, deletedIds, onPlay, playlistId, queue, songId])
}

function usePlaylistTrackOrder(playlist: PlaylistDetail, canManage: boolean, deletedIds: ReadonlySet<string>) {
  const router = useRouter()
  const editSongModal = useEditSongModal()
  const [query, setQuery] = useState("")
  const [sourceSongs, setSourceSongs] = useState(playlist.songs)
  const [orderedSongs, setOrderedSongs] = useState(playlist.songs)
  const [savingOrder, setSavingOrder] = useState(false)
  const [removingSongId, setRemovingSongId] = useState<string | null>(null)
  const savingOrderRef = useRef(false)
  const orderRef = useRef(playlist.songs)
  const listRef = useRef<HTMLDivElement>(null)
  const activeDrag = useRef<ActiveDrag | null>(null)
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null)
  usePlaylistOrderSync(orderedSongs, playlist.id)

  if (playlist.songs !== sourceSongs) {
    setSourceSongs(playlist.songs)
    setOrderedSongs(playlist.songs)
  }

  useEffect(() => { orderRef.current = orderedSongs }, [orderedSongs])

  const filtered = useMemo(() => {
    const normalizedQuery = query.toLowerCase().trim()
    return orderedSongs
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => !deletedIds.has(String(item.song_id)) &&
        `${item.song.title} ${item.song.author}`.toLowerCase().includes(normalizedQuery))
  }, [orderedSongs, deletedIds, query])
  const dropMarker = useMemo(() => {
    if (!dragPreview) return null
    const source = orderedSongs.findIndex(item => item.song_id === dragPreview.songId)
    if (source < 0 || source === dragPreview.destination) return null
    const remaining = orderedSongs.filter(item => item.song_id !== dragPreview.songId)
    const movingUp = dragPreview.destination < source
    const anchor = remaining[movingUp ? dragPreview.destination : dragPreview.destination - 1]
    return anchor ? { songId: anchor.song_id, edge: movingUp ? "top" as const : "bottom" as const } : null
  }, [dragPreview, orderedSongs])

  const persistOrder = async (previous: PlaylistSongWithSong[]) => {
    if (savingOrderRef.current) return
    const current = orderRef.current
    if (current.every((item, index) => item.song_id === previous[index]?.song_id)) return
    savingOrderRef.current = true
    setSavingOrder(true)

    try {
      const response = await fetch(`/api/playlists/${playlist.id}/order`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ songIds: current.map(item => item.song_id) }),
      })
      const bodyText = await response.text()

      if (!response.ok) {
        throw new Error(httpErrorMessage({
          action: "Save playlist order",
          status: response.status,
          statusText: response.statusText,
          url: response.url,
          bodyText,
          contentType: response.headers.get("content-type") ?? "",
        }))
      }

      router.refresh()
    } catch (error) {
      orderRef.current = previous
      setOrderedSongs(previous)
      toast.error(errorText(error))
      router.refresh()
    } finally {
      savingOrderRef.current = false
      setSavingOrder(false)
    }
  }

  const moveSong = (songId: string, direction: number) => {
    if (savingOrderRef.current || query.trim()) return
    const previous = orderRef.current
    const index = previous.findIndex(item => item.song_id === songId)
    const destination = index + direction
    if (index < 0 || destination < 0 || destination >= previous.length) return
    const next = [...previous];
    [next[index], next[destination]] = [next[destination], next[index]]
    orderRef.current = next
    setOrderedSongs(next)
    persistOrder(previous)
  }

  const getDropIndex = (source: number, clientY: number) => {
    const rows = listRef.current?.children
    if (!rows || rows.length !== orderRef.current.length) return source
    // The dragged row stays in place. Search the other rows' midpoints for its insertion slot.
    let first = 0
    let last = rows.length - 1

    while (first < last) {
      const middle = Math.floor((first + last) / 2)
      const row = rows.item(middle >= source ? middle + 1 : middle)
      if (!(row instanceof HTMLElement)) return source
      const bounds = row.getBoundingClientRect()

      if (clientY > bounds.top + bounds.height / 2) first = middle + 1
      else last = middle
    }

    return first
  }

  const startDrag = (event: PointerEvent<HTMLButtonElement>, songId: string) => {
    if (!canManage || savingOrderRef.current || query.trim() || event.button !== 0 || !event.isPrimary) return
    const source = orderRef.current.findIndex(item => item.song_id === songId)
    if (source < 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    activeDrag.current = { songId, source, pointerId: event.pointerId, startY: event.clientY, moved: false, initialOrder: orderRef.current }
  }

  const updateDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = activeDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (!drag.moved && Math.abs(event.clientY - drag.startY) < 4) return
    drag.moved = true
    event.preventDefault()
    const destination = getDropIndex(drag.source, event.clientY)

    setDragPreview(previous => previous?.songId === drag.songId && previous.destination === destination
      ? previous
      : { songId: drag.songId, destination })
  }

  const stopDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = activeDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    activeDrag.current = null
    setDragPreview(null)
    if (!drag.moved || savingOrderRef.current || query.trim()) return
    const previous = drag.initialOrder
    if (previous.length !== orderRef.current.length || previous.some((item, index) => item.song_id !== orderRef.current[index].song_id)) return
    const destination = getDropIndex(drag.source, event.clientY)
    if (drag.source === destination) return
    const next = [...previous]
    next.splice(destination, 0, ...next.splice(drag.source, 1))
    orderRef.current = next
    setOrderedSongs(next)
    persistOrder(previous)
  }

  const cancelDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (activeDrag.current?.pointerId !== event.pointerId) return
    activeDrag.current = null
    setDragPreview(null)
  }

  const editSong = (song: Song) => {
    editSongModal.onOpen(song, updated => {
      const next = orderRef.current.map(item => item.song_id === updated.id ? { ...item, song: updated } : item)
      orderRef.current = next
      setOrderedSongs(next)
    }, playlist.id, { id: playlist.id, slug: playlist.slug, title: playlist.title, canRemove: canManage })
  }

  const handleDeletedSong = (deletedId: string) => {
    const next = orderRef.current.filter(item => String(item.song_id) !== deletedId)
    orderRef.current = next
    setOrderedSongs(next)
  }

  const removeSong = async (song: Song) => {
    if (savingOrderRef.current || removingSongId) return
    if (!window.confirm(`Remove "${song.title}" from this playlist? The song will remain in the library and other playlists.`)) return
    setRemovingSongId(song.id)

    try {
      const response = await fetch(`/api/playlists/${playlist.id}/songs/${song.id}`, { method: "DELETE" })
      const bodyText = await response.text()

      if (!response.ok) {
        throw new Error(httpErrorMessage({
          action: "Remove song from playlist",
          status: response.status,
          statusText: response.statusText,
          url: response.url,
          bodyText,
          contentType: response.headers.get("content-type") ?? "",
        }))
      }

      const next = orderRef.current.filter(item => item.song_id !== song.id)
      orderRef.current = next
      setOrderedSongs(next)
      toast.success("Song removed from playlist.")
      router.refresh()
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setRemovingSongId(null)
    }
  }

  return {
    query, setQuery, orderedSongs, savingOrder, removingSongId, listRef, dragPreview,
    filtered, dropMarker, moveSong, startDrag, updateDrag, stopDrag, cancelDrag, editSong,
    handleDeletedSong, removeSong,
  }
}

function usePlaylistTrackPlayback(playlistId: string, songId: string, orderedSongs: PlaylistSongWithSong[], deletedIds: ReadonlySet<string>) {
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [shuffleSeed, setShuffleSeed] = useState<string[]>([])

  const queue = useMemo(() => {
    const songs = orderedSongs.filter(item => !deletedIds.has(String(item.song_id))).map(item => item.song)
    if (!shuffle) return songs
    return [...songs].sort((a, b) => shuffleSeed.indexOf(a.id) - shuffleSeed.indexOf(b.id))
  }, [orderedSongs, shuffle, shuffleSeed, deletedIds])

  const handleLockedSong = (id: string) => {
    const song = queue.find(item => item.id === id)
    if (!song?.is_paid) return false
    setPurchaseModalOpen(true)
    return true
  }

  const onPlay = useOnPlay(queue, handleLockedSong, playlistId)
  const player = usePlayer()
  usePlaylistSongQuery(player.activeId, player.sourcePlaylistId, playlistId, queue, songId, deletedIds, onPlay)
  const playable = queue.filter(song => song.can_play)

  const toggleShuffle = () => {
    if (shuffle) {
      setShuffle(false)
      return
    }

    if (!window.confirm("Mix these songs into a random order?")) return
    const ids = orderedSongs.map(item => item.song.id)

    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]]
    }

    setShuffleSeed(ids)
    setShuffle(true)
  }

  return {
    purchaseModalOpen, setPurchaseModalOpen, shuffle, queue, onPlay, player, playable,
    toggleShuffle,
  }
}

// Keep desktop actions aligned when only some tracks have a paid play button.
function playlistTrackLayout(queue: Song[], viewerId: string | null, canManage: boolean, isOwner: boolean) {
  const sharedActions = 3 + Number(Boolean(viewerId))
  const managementActions = canManage ? 1 + Number(isOwner) : 0
  const paidActions = Number(queue.some(song => song.is_paid))
  return { "--track-action-count": sharedActions + managementActions + paidActions } as CSSProperties
}

function playlistCommerceState(commerce: PlaylistDetail["commerce"]) {
  const unavailable = commerce?.ready === false
  return {
    hasAccess: Boolean(commerce?.purchased || commerce?.can_manage),
    showPurchase: !unavailable && Boolean(commerce?.purchased || (commerce?.sales_enabled && !commerce?.can_manage)),
  }
}

export default function PlaylistDetailContent({
  canManage,
  canDelete = canManage,
  viewerId,
  playlist,
  songId = "",
}: {
  canManage: boolean
  canDelete?: boolean
  viewerId: string | null
  playlist: PlaylistDetail
  songId?: string
}) {
  const { isOwner } = useOwnerStore()
  const { ids: deletedIds } = useDeletedSongs()
  const suggestSongModal = useSuggestSongModal()
  const [editing, setEditing] = useState(false)
  const {
    query, setQuery, orderedSongs, savingOrder, removingSongId, listRef, dragPreview,
    filtered, dropMarker, moveSong, startDrag, updateDrag, stopDrag, cancelDrag, editSong,
    handleDeletedSong, removeSong,
  } = usePlaylistTrackOrder(playlist, canManage, deletedIds)
  const {
    purchaseModalOpen, setPurchaseModalOpen, shuffle, queue, onPlay, player, playable,
    toggleShuffle,
  } = usePlaylistTrackPlayback(playlist.id, songId, orderedSongs, deletedIds)
  const commerce = playlist.commerce
  const trackLayout = playlistTrackLayout(queue, viewerId, canManage, isOwner)
  const { hasAccess, showPurchase } = playlistCommerceState(commerce)

  return (
    <div className="flex flex-1 flex-col px-[var(--page-inset)] pb-4 pt-3">
      {commerce?.ready === false && (
        <p role="status" className="mb-3 rounded-lg border border-white/10 bg-elevated p-3 text-sm text-neutral-300">
          Playlist access is being set up. Please check back shortly.
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button
          className="flex w-auto items-center gap-2 px-4 py-2 text-sm"
          disabled={!playable.length}
          onClick={() => onPlay(playable[0].id)}>
          <FiPlay fill="currentColor" size={17} />
          {hasAccess || playable.length === queue.length
            ? "Play playlist"
            : playable.some(song => song.is_paid)
            ? "Play available songs"
            : "Play free songs"}
        </Button>
        <button
          aria-label="Shuffle playlist"
          aria-pressed={shuffle}
          onClick={toggleShuffle}
          className={`rounded-full border p-2.5 transition focus-visible:outline-neon ${
            shuffle ? "border-neon/40 bg-neon/10 text-neon" : "border-white/10 text-neutral-400 hover:text-white"
          }`}>
          <FiShuffle size={19} />
        </button>
        {canManage && (
          <button
            onClick={() => setEditing(true)}
            className="edit-icon-button flex items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-xs hover:border-white/25">
            <FiEdit2 size={14} />
            Edit playlist
          </button>
        )}
        {canDelete && <DeletePlaylistButton id={playlist.id} title={playlist.title} />}
        <EmbedSnippet
          songId={
            player.sourcePlaylistId === playlist.id && queue.some(song => String(song.id) === String(player.activeId ?? ""))
              ? String(player.activeId)
              : String(orderedSongs[0]?.song.id ?? "")
          }
        />
        {showPurchase && !purchaseModalOpen && (
          <div className="w-full min-w-0 sm:ml-auto sm:w-[280px] sm:max-w-full">
            <PlaylistPurchasePanel playlist={playlist} onOpenCheckout={() => setPurchaseModalOpen(true)} />
          </div>
        )}
      </div>
      <div className="mb-6">
        <section className="playlist-tracks min-w-0" style={trackLayout} aria-label="Playlist songs">
          <div className="relative mb-4 w-full sm:w-56">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
            <Input
              aria-label="Search songs in this playlist"
              className="py-2 pl-9"
              placeholder="Find a song…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>
          <div className="mb-1 border-b border-white/10 pb-2" />
          {filtered.length === 0 && (
            <div className="rounded-lg border border-dashed border-white/10 px-4 py-6 text-center text-sm text-neutral-400">
              {query
                ? "No songs match your search."
                : canManage
                ? "Your playlist is ready for music. Add songs from the library."
                : "New music is on its way. Check back soon."}
            </div>
          )}
          <div ref={listRef}>
            {filtered.map(({ item, index }) => (
              <PlaylistTrackRow key={item.song_id} item={item} index={index} playlistTitle={playlist.title} playlistSlug={playlist.slug}
                canManage={canManage} canDeleteSong={isOwner} canEditSong={canManage && (item.song.user_id === viewerId || Boolean(commerce?.can_manage))}
                canReorder={canManage && !savingOrder && !query.trim()}
                removing={savingOrder || removingSongId !== null}
                isDragging={dragPreview?.songId === item.song_id}
                dropEdge={dropMarker?.songId === item.song_id ? dropMarker.edge : null}
                onPlay={onPlay} onEdit={editSong} onSuggest={viewerId ? song => suggestSongModal.onOpen(song) : undefined} onRemove={removeSong} onDeleted={handleDeletedSong}
                onPointerDown={startDrag} onPointerMove={updateDrag} onPointerUp={stopDrag} onPointerCancel={cancelDrag}
                onMove={moveSong} />
            ))}
          </div>
        </section>
      </div>
      <footer className="mt-auto border-t border-white/10 pt-3">
        <SupportLink />
        <p className="mt-2 text-xs text-neutral-500">
          Enjoying the music? Support the library with an optional donation. Donations do not unlock playlists.
        </p>
      </footer>
      {editing && <PlaylistEditor playlist={playlist} onClose={() => setEditing(false)} />}
      {purchaseModalOpen && (
        <Modal
          isOpen
          onChange={open => { if (!open) setPurchaseModalOpen(false) }}
          title="Unlock this playlist"
          description={commerce?.sales_enabled
            ? `One-time payment of ${formatPlaylistPrice(commerce.price_cents)} unlocks the paid tracks.`
            : "This playlist has no tracks available for purchase yet."}>
          <PlaylistPurchasePanel playlist={playlist} showAnchor={false} />
        </Modal>
      )}
    </div>
  )
}
