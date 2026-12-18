"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { TbPlaylistAdd } from "react-icons/tb"
import { FiLoader, FiSearch } from "react-icons/fi"

import useSearchModal from "@/hooks/useSearchModal"
import { useAutoFocus } from "@/hooks/useAutoFocus"
import useDebounce from "@/hooks/useDebounce"
import useOnPlay from "@/hooks/useOnPlay"
import useEditSongModal from "@/hooks/useEditSongModal"
import useDeletedSongs from "@/hooks/useDeletedSongs"
import { useCurrentPlaylist } from "@/hooks/useCurrentPlaylist"
import { useUser } from "@/app/providers/UserProvider"
import { addSongToPlaylist } from "@/libs/addSongToPlaylist"
import searchSongsAndPlaylistsAction from "@/actions/searchSongsAndPlaylistsAction"
import { errorText } from "@/libs/errorText"
import { matchedSongTags } from "@/libs/songTags"
import type { Song } from "@/types"

import Input from "./Input"
import Modal from "./Modal"
import MediaItem from "./MediaItem"
import DeleteSongButton from "./DeleteSongButton"
import SongRequestLink from "./SongRequestLink"

type SearchResponse = Awaited<ReturnType<typeof searchSongsAndPlaylistsAction>>
const emptyResults: Exclude<SearchResponse, string> = { songs: [], playlists: [], songPlaylists: {} }
type SearchOutcome = { status: "success" } | { status: "error"; message: string }

function SearchInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { isOpen } = useSearchModal()
  const inputRef = useRef<HTMLInputElement>(null)
  useAutoFocus(inputRef, isOpen)

  return (
    <div className="relative shrink-0">
      <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neon/70" size={16} />
      <Input
        ref={inputRef}
        className="pl-9"
        placeholder="Search songs, tags and playlists..."
        value={value}
        onChange={event => onChange(event.target.value)}
      />
    </div>
  )
}

function useSearchResults(isOpen: boolean, query: string, debouncedQuery: string, editingSong: boolean) {
  const [searchState, setSearchState] = useState({ results: emptyResults, outcome: null as SearchOutcome | null })
  const { results, outcome } = searchState

  const setResults = (nextResults: typeof results | ((current: typeof results) => typeof results)) => {
    setSearchState(current => ({ ...current, results: typeof nextResults === "function" ? nextResults(current.results) : nextResults }))
  }

  const setOutcome = (nextOutcome: SearchOutcome | null) => setSearchState(current => ({ ...current, outcome: nextOutcome }))
  const resetKey = `${isOpen}:${editingSong}:${query}`
  const [prevResetKey, setPrevResetKey] = useState(resetKey)

  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey)
    setOutcome(null)
    if (!isOpen || !query) setResults(emptyResults)
  }

  useEffect(() => {
    if (!isOpen || !query || query !== debouncedQuery || editingSong) return

    let isCancelled = false

    const fetchResults = async () => {
      let result: SearchResponse

      try {
        result = await searchSongsAndPlaylistsAction(query)
      } catch (error) {
        result = errorText(error)
      }

      if (isCancelled) return

      if (typeof result === "string") {
        setResults(emptyResults)
        setOutcome({ status: "error", message: result })
      } else {
        setResults(result)
        setOutcome({ status: "success" })
      }
    }

    void fetchResults()
    return () => {
      isCancelled = true
    }
  }, [isOpen, query, debouncedQuery, editingSong])

  const isSearching = isOpen && Boolean(query) && !editingSong && outcome === null
  return { results, setResults, outcome, isSearching }
}

function useSearchModalResults(isOpen: boolean) {
  const [searchValue, setSearchValue] = useState("")
  const query = searchValue.trim()
  const debouncedQuery = useDebounce(query, 500)
  const editSongModal = useEditSongModal()
  const { results, setResults, outcome, isSearching } = useSearchResults(isOpen, query, debouncedQuery, editSongModal.isOpen)
  const { songs, playlists, songPlaylists } = results
  const { ids: deletedIds } = useDeletedSongs()
  const visibleSongs = songs.filter(song => !deletedIds.has(String(song.id)))
  const onPlay = useOnPlay(visibleSongs)

  const showResultList = visibleSongs.length > 0 || playlists.length > 0
  const showEmptyState = outcome?.status === "success" && !showResultList
  return { searchValue, setSearchValue, debouncedQuery, editSongModal, setResults, outcome, isSearching, playlists, songPlaylists, visibleSongs, onPlay, showResultList, showEmptyState }
}

function useSearchPlaylistActions(isOpen: boolean, isOwner: boolean, setResults: ReturnType<typeof useSearchResults>["setResults"]) {
  const router = useRouter()
  const { user } = useUser()
  const currentPlaylist = useCurrentPlaylist(isOpen && isOwner, user?.id)
  const [addingSongId, setAddingSongId] = useState<string | null>(null)

  const addToCurrentPlaylist = async (song: Song) => {
    if (!currentPlaylist || addingSongId) return
    const songId = String(song.id)

    const recordMembership = () => setResults(previous => ({
      ...previous,
      songPlaylists: { ...previous.songPlaylists, [songId]: [...(previous.songPlaylists[songId] ?? []), currentPlaylist] },
    }))

    setAddingSongId(songId)

    try {
      await addSongToPlaylist(currentPlaylist.id, songId)
      recordMembership()
      toast.success("Added to playlist!")
      router.refresh()
    } catch (error) {
      if ((error as { code?: string })?.code === "23505") {
        recordMembership()
        toast.error("This song is already in this playlist. Choose another song.")
      } else toast.error(errorText(error))
    } finally {
      setAddingSongId(null)
    }
  }

  return { currentPlaylist, addingSongId, addToCurrentPlaylist }
}

const SearchCtrlKModal = ({ isOwner }: { isOwner: boolean }) => {
  const { isOpen, onClose } = useSearchModal()
  const {
    searchValue, setSearchValue, debouncedQuery, editSongModal, setResults, outcome, isSearching,
    playlists, songPlaylists, visibleSongs, onPlay, showResultList, showEmptyState,
  } = useSearchModalResults(isOpen)
  const { currentPlaylist, addingSongId, addToCurrentPlaylist } = useSearchPlaylistActions(isOpen, isOwner, setResults)

  const onChange = (open: boolean) => {
    if (!open) onClose()
  }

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
        <SearchInput value={searchValue} onChange={setSearchValue} />

        <SongRequestLink isOwner={isOwner} onClick={onClose} />
        {isSearching && (
          <p className="flex shrink-0 items-center gap-2 text-sm text-neutral-400" role="status">
            <FiLoader size={15} aria-hidden="true" className="text-neon motion-safe:animate-spin" />
            Searching…
          </p>
        )}
        {outcome?.status === "error" && <p className="shrink-0 text-sm text-red-400" role="alert">{outcome.message}</p>}
        {showEmptyState && <p className="text-sm text-neutral-400" role="status">No results found.</p>}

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
                        matchedTags={matchedSongTags(song.tags, debouncedQuery)}
                        onPlaylistClick={() => onChange(false)}
                        showMetadataIcons
                        playFromRow
                        editIconSize={15}
                        compactOnMobile
                        onEdit={isOwner ? () => editSongModal.onOpen(song, updated => setResults(previous => ({
                          ...previous,
                          songs: previous.songs.map(item => item.id === updated.id ? updated : item),
                        })), undefined, currentPlaylist ? { ...currentPlaylist, canRemove: true } : null) : undefined}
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
                      <DeleteSongButton nativeConfirmation className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md hover:bg-white/10" song={song} onDeleted={() => setResults(previous => ({
                        ...previous,
                        songs: previous.songs.filter(item => item.id !== song.id),
                      }))} />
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
          </div>
        )}
      </div>
    </Modal>
  )
}

export default SearchCtrlKModal
