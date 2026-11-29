"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { TbPlaylistAdd } from "react-icons/tb"
import { FiSearch } from "react-icons/fi"

import useSearchModal from "@/hooks/useSearchModal"
import useDebounce from "@/hooks/useDebounce"
import useOnPlay from "@/hooks/useOnPlay"
import useOwnerStore from "@/hooks/useOwnerStore"
import useEditSongModal from "@/hooks/useEditSongModal"
import useDeletedSongs from "@/hooks/useDeletedSongs"
import { useCurrentPlaylist } from "@/hooks/useCurrentPlaylist"
import { useUser } from "@/hooks/useUser"
import { addSongToPlaylist } from "@/libs/addSongToPlaylist"
import searchSongsAndPlaylistsAction from "@/actions/searchSongsAndPlaylistsAction"
import { errorText } from "@/libs/errorText"
import { matchedSongTags } from "@/libs/songTags"
import { Playlist, PlaylistOption, Song } from "@/types"

import Input from "./Input"
import Modal from "./Modal"
import MediaItem from "./MediaItem"
import DeleteSongButton from "./DeleteSongButton"

function useSearchResults(isOpen: boolean, debouncedSearchValue: string, editingSong: boolean) {
  const [songs, setSongs] = useState<Song[]>([])
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [songPlaylists, setSongPlaylists] = useState<Record<string, Pick<PlaylistOption, "id" | "slug" | "title">[]>>({})
  const [errorMessage, setErrorMessage] = useState("")
  const resetKey = `${isOpen}:${debouncedSearchValue}`
  const [prevResetKey, setPrevResetKey] = useState(resetKey)
  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey)
    if (!isOpen || !debouncedSearchValue) {
      setSongs([])
      setPlaylists([])
      setSongPlaylists({})
    }
  }

  useEffect(() => {
    if (!isOpen || !debouncedSearchValue || editingSong) return

    let isCancelled = false

    const fetchFn = async () => {
      setErrorMessage("")
      try {
        const result = await searchSongsAndPlaylistsAction(debouncedSearchValue)
        if (isCancelled) return

        if (typeof result === "string") {
          setSongs([])
          setPlaylists([])
          setSongPlaylists({})
          setErrorMessage(result)
          return
        }

        setSongs(result.songs)
        setPlaylists(result.playlists)
        setSongPlaylists(result.songPlaylists)
      } catch (error) {
        if (isCancelled) return
        setSongs([])
        setPlaylists([])
        setSongPlaylists({})
        setErrorMessage(errorText(error))
      }
    }

    fetchFn()
    return () => {
      isCancelled = true
    }
  }, [isOpen, debouncedSearchValue, editingSong])
  return { songs, setSongs, playlists, songPlaylists, setSongPlaylists, errorMessage }
}

const SearchCtrlKModal = () => {
  const { isOpen, onClose } = useSearchModal()

  const [searchValue, setSearchValue] = useState("")
  const debouncedSearchValue = useDebounce(searchValue, 500)
  const editSongModal = useEditSongModal()
  const { songs, setSongs, playlists, songPlaylists, setSongPlaylists, errorMessage } = useSearchResults(isOpen, debouncedSearchValue, editSongModal.isOpen)
  const deletedIds = useDeletedSongs(state => state.ids)
  const visibleSongs = songs.filter(song => !deletedIds.has(String(song.id)))
  const onPlay = useOnPlay(visibleSongs)
  const { isOwner } = useOwnerStore()
  const pathname = usePathname()
  const router = useRouter()
  const { user } = useUser()
  const routeSlug = pathname?.match(/^\/playlists\/([^/]+)\/?$/)?.[1]
  const currentPlaylist = useCurrentPlaylist(isOpen && isOwner, user?.id, routeSlug)
  const [addingSongId, setAddingSongId] = useState<string | null>(null)

  const addToCurrentPlaylist = async (song: Song) => {
    if (!currentPlaylist || addingSongId) return
    setAddingSongId(String(song.id))
    try {
      await addSongToPlaylist(currentPlaylist.id, String(song.id))
      setSongPlaylists(previous => ({ ...previous, [String(song.id)]: [...(previous[String(song.id)] ?? []), currentPlaylist] }))
      toast.success("Added to playlist!")
      router.refresh()
    } catch (error) {
      if ((error as { code?: string })?.code === "23505") {
        setSongPlaylists(previous => ({ ...previous, [String(song.id)]: [...(previous[String(song.id)] ?? []), currentPlaylist] }))
        toast.error("This song is already in this playlist. Choose another song.")
      } else toast.error(errorText(error))
    } finally {
      setAddingSongId(null)
    }
  }

  const onChange = (open: boolean) => {
    if (!open) onClose()
  }

  const showEmptyState = Boolean(debouncedSearchValue) && !errorMessage && visibleSongs.length === 0 && playlists.length === 0
  const showResultList = visibleSongs.length > 0 || playlists.length > 0 || showEmptyState

  return (
    <Modal
      isOpen={isOpen}
      onChange={onChange}
      title="Search"
      description="Search songs and playlists."
      contentClassName="flex h-auto max-h-[calc(100dvh-2rem)] flex-col overflow-hidden border-neon/20 shadow-neon-lg md:max-h-[85vh] md:max-w-[600px]"
      bodyClassName="flex h-auto min-h-0 flex-1 flex-col overflow-hidden"
      onOpenAutoFocus={event => event.preventDefault()}
      onExitComplete={() => {
        if (!isOpen) setSearchValue("")
      }}>
      <div className="flex min-h-0 flex-1 flex-col gap-y-4">
        <div className="relative shrink-0">
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neon/70" size={16} />
          <Input
            className="pl-9"
            placeholder="Search songs, tags and playlists..."
            value={searchValue}
            onChange={event => setSearchValue(event.target.value)}
            autoFocus
          />
        </div>

        {errorMessage && <p className="shrink-0 text-sm text-red-400">{errorMessage}</p>}

        {showResultList && (
          <div className="scrollbar flex min-h-0 flex-1 flex-col gap-y-4 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-gutter:auto]">
            {visibleSongs.length > 0 && (
              <div className="flex flex-col gap-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Songs</p>
                {visibleSongs.map(song => (
                  <div
                    key={song.id}
                    className="flex min-w-0 items-center rounded-md border border-transparent transition hover:border-neon/40 hover:bg-elevated hover:shadow-neon-sm">
                    <div className="min-w-0 flex-1">
                      <MediaItem
                        onClick={id => onPlay(id)}
                        data={song}
                        playlists={songPlaylists[String(song.id)] ?? []}
                        matchedTags={matchedSongTags(song.tags, debouncedSearchValue)}
                        onPlaylistClick={() => onChange(false)}
                        showMetadataIcons
                        editIconSize={15}
                        compactOnMobile
                        onEdit={isOwner ? () => editSongModal.onOpen(song, updated => setSongs(prev => prev.map(item => item.id === updated.id ? updated : item)), undefined, currentPlaylist ? { ...currentPlaylist, canRemove: true } : null) : undefined}
                      />
                    </div>
                    {currentPlaylist && !songPlaylists[String(song.id)]?.some(playlist => playlist.id === currentPlaylist.id) && (
                      <button type="button" aria-label={`Add ${song.title} to ${currentPlaylist.title}`}
                        title={`Add to ${currentPlaylist.title}`} disabled={addingSongId !== null}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-neutral-400 transition hover:bg-white/10 hover:text-neon disabled:opacity-50"
                        onClick={() => addToCurrentPlaylist(song)}>
                        <TbPlaylistAdd size={19} />
                      </button>
                    )}
                    {isOwner && (
                      <DeleteSongButton nativeConfirmation className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md hover:bg-white/10" song={song} onDeleted={() => setSongs(prev => prev.filter(item => item.id !== song.id))} />
                    )}
                  </div>
                ))}
              </div>
            )}

            {playlists.length > 0 && (
              <div className="flex flex-col gap-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Playlists</p>
                {playlists.map(playlist => (
                  <Link
                    key={playlist.id}
                    href={`/playlists/${playlist.slug}`}
                    prefetch={false}
                    onClick={() => onChange(false)}
                    className="rounded-md border border-white/5 bg-elevated/60 px-3 py-2 text-sm text-white transition hover:border-neon/20 hover:bg-elevated">
                    {playlist.title}
                  </Link>
                ))}
              </div>
            )}

            {showEmptyState && <p className="text-sm text-neutral-400">No results found.</p>}
          </div>
        )}
      </div>
    </Modal>
  )
}

export default SearchCtrlKModal
