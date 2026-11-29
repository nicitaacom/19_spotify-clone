"use client"

import { useEffect, useRef, useState } from "react"
import { FieldValues, SubmitHandler, useForm, useWatch } from "react-hook-form"
import toast from "react-hot-toast"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { FiCornerDownLeft, FiX } from "react-icons/fi"

import { getSongPlaylists } from "@/actions/songPlaylists"
import useAddToPlaylistModal from "@/hooks/useAddToPlaylistModal"
import useEditSongModal from "@/hooks/useEditSongModal"
import useOwnerStore from "@/hooks/useOwnerStore"
import { useHotkey } from "@/hooks/useHotkey"
import { useUser } from "@/hooks/useUser"
import { addSongToPlaylist } from "@/libs/addSongToPlaylist"
import { errorText, httpErrorMessage, readJsonBody } from "@/libs/errorText"
import { fetchBilingualSongTags } from "@/libs/fetchBilingualSongTags"
import { normalizeSongTags, songTagsWithDraft } from "@/libs/songTags"
import { useCurrentPlaylist } from "@/hooks/useCurrentPlaylist"
import { getSimilarSongPlaylists } from "@/actions/songPlaylists"
import { getSupabasePublicUrl } from "@/libs/helpers"
import type { Song } from "@/types"

import AccessCheckbox from "./AccessCheckbox"
import CoverImage from "./CoverImage"
import Modal from "./Modal"
import Input from "./Input"
import Button from "./Button"
import { SongTagsInput } from "./SongTagsInput"

const SAVE_SONG_HOTKEY_MODIFIERS: Array<"ctrl"> = ["ctrl"]

function useCoverPreview(song: Song | null, files: FileList | null) {
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null)
  const file = files?.[0]
  useEffect(() => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") setPreview({ file, url: reader.result })
    }
    reader.readAsDataURL(file)
    return () => { if (reader.readyState === FileReader.LOADING) reader.abort() }
  }, [file])
  return file && preview?.file === file ? preview.url : getSupabasePublicUrl("images", song?.image_path)
}

function useSongDetails(
  isOpen: boolean,
  isOwner: boolean,
  canEditTags: boolean,
  song: Song | null,
  playlistNonce: number,
  setSongPlaylistRows: React.Dispatch<React.SetStateAction<{ songId: string; items: { id: string; slug: string; title: string; canRemove: boolean }[] } | null>>,
  setPlaylistError: React.Dispatch<React.SetStateAction<string>>,
  setTagDraft: React.Dispatch<React.SetStateAction<{ songId: string; tags: string[] } | null>>,
) {
  useEffect(() => {
    if (!isOpen || !song || !isOwner) return
    let ignore = false
    const songId = song.id
    setPlaylistError("")
    void getSongPlaylists(songId).then(items => {
      if (!ignore) setSongPlaylistRows({ songId, items })
    }).catch(error => {
      if (!ignore) { setSongPlaylistRows(null); setPlaylistError(errorText(error)) }
    })
    return () => { ignore = true }
  }, [isOpen, isOwner, song, playlistNonce, setSongPlaylistRows, setPlaylistError])

  useEffect(() => {
    if (!isOpen || !song || !canEditTags) return
    let ignore = false
    const songId = song.id
    void fetch(`/api/songs/${songId}`)
      .then(response => (response.ok ? readJsonBody<unknown>(response, `Song ${songId} tags`) : null))
      .then(body => {
        if (ignore || !body || typeof body !== "object" || !("song" in body)) return
        const storedTags = (body as { song?: { tags?: unknown } }).song?.tags
        const nextTags = Array.isArray(storedTags) ? normalizeSongTags(storedTags) : []
        setTagDraft(current => (current && current.songId === songId ? current : { songId, tags: nextTags }))
      })
      .catch(() => undefined)
    return () => { ignore = true }
  }, [isOpen, canEditTags, song, setTagDraft])
}

function useSimilarSongPlaylists(
  isOpen: boolean, isOwner: boolean, song: Song | null, playlistNonce: number,
  setSimilarSongs: React.Dispatch<React.SetStateAction<{ songId: string; items: Awaited<ReturnType<typeof getSimilarSongPlaylists>> } | null>>,
) {
  useEffect(() => {
    if (!isOpen || !isOwner || !song) return
    let ignore = false
    void getSimilarSongPlaylists(String(song.id)).then(items => {
      if (!ignore) setSimilarSongs({ songId: String(song.id), items })
    }).catch(() => { if (!ignore) setSimilarSongs(null) })
    return () => { ignore = true }
  }, [isOpen, isOwner, song, playlistNonce, setSimilarSongs])
}

const EditSongModal = () => {
  const { isOpen, song, playlistId, onUpdate, onClose } = useEditSongModal()

  const router = useRouter()
  const pathname = usePathname()
  const { user } = useUser()
  const userId = user?.id
  const routeSlug = pathname?.match(/^\/playlists\/([^/]+)\/?$/)?.[1]
  const [addingCurrentPlaylist, setAddingCurrentPlaylist] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [removingPlaylistId, setRemovingPlaylistId] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const submitGuard = useRef(false)
  const [playlistNonce, setPlaylistNonce] = useState(0)
  const [playlistError, setPlaylistError] = useState("")
  const [songPlaylistRows, setSongPlaylistRows] = useState<{ songId: string; items: { id: string; slug: string; title: string; canRemove: boolean }[] } | null>(null)
  const [similarSongs, setSimilarSongs] = useState<{ songId: string; items: Awaited<ReturnType<typeof getSimilarSongPlaylists>> } | null>(null)
  const [tagDraft, setTagDraft] = useState<{ songId: string; tags: string[] } | null>(null)
  const { isOwner } = useOwnerStore()
  const currentPlaylist = useCurrentPlaylist(isOpen && isOwner, userId, routeSlug)
  const addToPlaylistModal = useAddToPlaylistModal()
  const canEditTags = isOwner
  const addToPlaylistOpen = addToPlaylistModal.isOpen
  const [seenAddToPlaylistOpen, setSeenAddToPlaylistOpen] = useState(addToPlaylistOpen)
  if (addToPlaylistOpen !== seenAddToPlaylistOpen) {
    setSeenAddToPlaylistOpen(addToPlaylistOpen)
    if (!addToPlaylistOpen) setPlaylistNonce(value => value + 1)
  }
  const currentSongId = song ? String(song.id) : null
  const tags = tagDraft && tagDraft.songId === song?.id ? tagDraft.tags : song?.tags ?? []
  const knownPlaylists = songPlaylistRows && songPlaylistRows.songId === song?.id ? songPlaylistRows.items : []
  const playlistsReady = Boolean(song && songPlaylistRows?.songId === song.id)
  const needsPlaylist = isOwner && playlistsReady && knownPlaylists.length === 0
  const isSaveDisabled = isLoading || removingPlaylistId !== null || (isOwner && (!playlistsReady || needsPlaylist))
  const activePlaylistId = playlistId && knownPlaylists.some(playlist => playlist.id === playlistId) ? playlistId : undefined

  const addToCurrentPlaylist = async () => {
    if (!song || !currentPlaylist || addingCurrentPlaylist) return
    setAddingCurrentPlaylist(true)
    try {
      await addSongToPlaylist(currentPlaylist.id, song.id)
      toast.success("Added to playlist!")
      setPlaylistNonce(value => value + 1)
      router.refresh()
    } catch (error) {
      if ((error as { code?: string })?.code === "23505") {
        toast.error("This song is already in that playlist. Choose another playlist.")
        setPlaylistNonce(value => value + 1)
      } else toast.error(errorText(error))
    } finally {
      setAddingCurrentPlaylist(false)
    }
  }

  const removeFromPlaylist = async (playlist: { id: string; title: string }) => {
    if (!song || removingPlaylistId || isLoading) return
    if (!window.confirm(`Remove "${song.title}" from "${playlist.title}"? The uploaded song will remain in My Songs.`)) return
    setRemovingPlaylistId(playlist.id)
    try {
      const response = await fetch(`/api/playlists/${encodeURIComponent(playlist.id)}/songs/${encodeURIComponent(song.id)}`, { method: "DELETE" })
      const bodyText = await response.text()
      if (!response.ok) throw new Error(httpErrorMessage({
        action: "Remove song from playlist", status: response.status, statusText: response.statusText,
        url: response.url, bodyText, contentType: response.headers.get("content-type") ?? "",
      }))
      setSongPlaylistRows(current => current?.songId === song.id ? { ...current, items: current.items.filter(item => item.id !== playlist.id) } : current)
      toast.success("Song removed from playlist.")
      setPlaylistNonce(value => value + 1)
      router.refresh()
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setRemovingPlaylistId(null)
    }
  }

  useHotkey({
    hotkey: "Enter",
    modifiers: SAVE_SONG_HOTKEY_MODIFIERS,
    ignoreRepeat: true,
    isEnabled: isOpen && !isSaveDisabled && !addToPlaylistOpen,
    onKeyPressFn: () => formRef.current?.requestSubmit(),
  })

  const { register, handleSubmit, reset, control, setValue } = useForm<FieldValues>({
    defaultValues: { title: "", author: "", image: null, isPaid: false, requiresLogin: false },
  })

  const isPaid = Boolean(useWatch({ control, name: "isPaid" }))
  const requiresLogin = Boolean(useWatch({ control, name: "requiresLogin" }))
  const imageFiles = useWatch({ control, name: "image" }) as FileList | null
  const coverPreview = useCoverPreview(song, imageFiles)

  useEffect(() => {
    if (song) reset({ title: song.title, author: song.author, image: null, isPaid: Boolean(song.is_paid), requiresLogin: Boolean(song.requires_login) })
  }, [song, reset])

  useSongDetails(isOpen, isOwner, canEditTags, song, playlistNonce, setSongPlaylistRows, setPlaylistError, setTagDraft)

  useSimilarSongPlaylists(isOpen, isOwner, song, playlistNonce, setSimilarSongs)

  const resetEditState = () => {
    reset()
    setTagDraft(null)
    setSongPlaylistRows(null)
    setSimilarSongs(null)
    setPlaylistError("")
  }

  const onChange = (open: boolean) => {
    if (!open) onClose()
  }

  const handleTagsChange = (nextTags: string[]) => {
    if (song) setTagDraft({ songId: song.id, tags: nextTags })
  }

  const onSubmit: SubmitHandler<FieldValues> = async (values, event) => {
    if (!song || submitGuard.current) return
    const title = values.title.trim()
    const author = values.author.trim()
    if (!title) { toast.error("Title is required."); return }
    if (!author) { toast.error("Author is required."); return }
    if (isOwner && knownPlaylists.length === 0) {
      toast.error("Add this song to a playlist first.")
      return
    }

    submitGuard.current = true
    setIsLoading(true)
    let imagePath = song.image_path
    let submittedTags = tags
    try {
      const form = event?.target instanceof HTMLFormElement ? event.target : null
      if (canEditTags) {
        submittedTags = await fetchBilingualSongTags(songTagsWithDraft(tags, form?.querySelector<HTMLInputElement>("[data-song-tags-input]")?.value ?? ""))
        setTagDraft({ songId: song.id, tags: submittedTags })
      }
      const formData = new FormData()
      formData.append("title", title)
      formData.append("author", author)
      if (canEditTags) formData.append("tags", JSON.stringify(submittedTags))
      if (values.image?.[0]) formData.append("image", values.image[0])
      if (activePlaylistId) {
        formData.append("playlistId", activePlaylistId)
        formData.append("isPaid", values.isPaid ? "true" : "false")
        formData.append("requiresLogin", values.requiresLogin ? "true" : "false")
      }
      const response = await fetch(`/api/songs/${song.id}`, { method: "PATCH", body: formData })
      const bodyText = await response.text()
      if (!response.ok) {
        throw new Error(httpErrorMessage({
          action: `Update song ${song.id}`,
          status: response.status,
          statusText: response.statusText,
          url: response.url,
          bodyText,
          contentType: response.headers.get("content-type") ?? "",
        }))
      }
      const body = JSON.parse(bodyText) as { image_path?: string }
      imagePath = body.image_path ?? imagePath
    } catch (error) {
      toast.error(errorText(error))
      return
    } finally { submitGuard.current = false; setIsLoading(false) }

    toast.success("Song updated.")
    onUpdate?.({ ...song, title, author, image_path: imagePath, ...(canEditTags ? { tags: submittedTags } : {}), is_paid: activePlaylistId ? Boolean(values.isPaid) : song.is_paid, requires_login: activePlaylistId ? Boolean(values.requiresLogin) : song.requires_login })
    router.refresh()
    onChange(false)
  }

  return (
    <Modal
      title="Edit song"
      description="Update the song details"
      isOpen={isOpen}
      onChange={onChange}
      hideHeader
      isShowCloseButton={false}
      contentClassName="flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-none p-0 sm:h-[min(820px,calc(100dvh-2rem))] sm:w-[calc(100vw-2rem)] sm:p-0 md:w-[calc(100vw-2rem)] md:max-w-[1100px]"
      bodyClassName="flex min-h-0 flex-1 flex-col"
      onExitComplete={() => {
        if (!isOpen) resetEditState()
      }}>
      <form
        ref={formRef}
        onSubmit={event => {
          const submit = handleSubmit(onSubmit)
          return submit(event)
        }}
        className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-12 shrink-0 items-center border-b border-white/30 bg-elevated">
          <div className="min-w-0 flex-1 px-4 text-center text-sm font-semibold text-white">
            Edit song{song ? ` · #${song.id}` : ""}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-12 w-12 shrink-0 items-center justify-center border-l border-white/30 text-neutral-300 hover:bg-white/10 hover:text-white">
            <FiX size={19} />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain md:grid md:grid-rows-[minmax(0,1fr)_minmax(9rem,30%)] md:overflow-hidden">
          <div className="flex shrink-0 flex-col md:grid md:min-h-0 md:shrink md:grid-cols-[minmax(300px,38%)_minmax(0,1fr)]">
            <section aria-label="Song details" className="min-w-0 space-y-2.5 border-b border-white/10 p-3 md:overflow-y-auto md:border-b-0 md:border-r md:p-4">
              <label className="block space-y-1 text-sm text-neutral-300">
                <span>Title</span>
                <Input id="title" className="py-2" disabled={isLoading} {...register("title", { required: true })} placeholder="Song title" />
              </label>
              <label className="block space-y-1 text-sm text-neutral-300">
                <span>Artist</span>
                <Input id="author" className="py-2" disabled={isLoading} {...register("author", { required: true })} placeholder="Song author" />
              </label>
              {canEditTags && <SongTagsInput key={song?.id} id="edit-song-tags" value={tags} onChange={handleTagsChange} disabled={isLoading} compact />}
              <label className="block min-w-0 space-y-1 text-sm text-neutral-300">
                <span>Replace cover image (optional)</span>
                <Input id="image" className="py-2" type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" disabled={isLoading} {...register("image")} />
              </label>
              {activePlaylistId && (
                <div className="space-y-2 border-t border-white/10 pt-2.5">
                  <AccessCheckbox compact checked={isPaid} disabled={isLoading} onChange={checked => setValue("isPaid", checked)} label="This is paid song" description="Listeners must purchase this playlist." />
                  <AccessCheckbox compact checked={requiresLogin} disabled={isLoading} onChange={checked => setValue("requiresLogin", checked)} label="Require login to listen" description="Listeners must sign in; no payment required unless paid is also selected." />
                  <p className="text-xs text-neutral-500">Paid applies to this playlist. Login applies wherever this song appears.</p>
                </div>
              )}
            </section>
            <section aria-label="Cover preview" className="flex min-h-[13rem] min-w-0 items-center justify-center bg-black md:min-h-0">
              {coverPreview ? (
                <div className="relative aspect-square h-auto max-h-[min(55vw,320px)] w-[min(55vw,320px)] max-w-full md:h-[min(75%,320px)] md:w-auto">
                  <CoverImage key={coverPreview} src={coverPreview} alt="Song cover preview" fill sizes="320px" unoptimized className="object-contain" />
                </div>
              ) : (
                <div className="text-center"><p className="text-sm text-neutral-300">No cover image</p><p className="mt-1 text-xs text-neutral-500">Choose a cover image</p></div>
              )}
            </section>
          </div>
        {isOwner && song && (
          <section aria-label="Song playlists" className="shrink-0 space-y-3 border-t border-white/10 bg-surface p-4 text-sm text-neutral-300 md:min-h-0 md:shrink md:overflow-y-auto">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="font-semibold text-white">Playlists</h3>
              <span className="text-xs text-neutral-400">Song #{song.id}</span>
            </div>
            {!playlistsReady ? <p>{playlistError ? "Unavailable" : "Loading..."}</p> : knownPlaylists.length === 0 ? <p>No playlists yet.</p> : (
              <ul className="space-y-1.5">
                {knownPlaylists.map(playlist => (
                  <li key={playlist.id} className="flex min-w-0 items-center gap-2 border-b border-white/10 bg-elevated/40 pl-3">
                    <Link href={`/playlists/${encodeURIComponent(playlist.slug)}`} prefetch={false} className="min-w-0 flex-1 break-words py-2 text-neon hover:underline">{playlist.title}</Link>
                    {playlist.canRemove && (
                      <button type="button" aria-label={`Remove from ${playlist.title}`} title={`Remove from ${playlist.title}`}
                        disabled={removingPlaylistId !== null || isLoading}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-neutral-400 transition hover:bg-red-400/10 hover:text-red-300 disabled:opacity-50"
                        onClick={() => removeFromPlaylist(playlist)}>
                        {removingPlaylistId === playlist.id ? <span className="text-xs">...</span> : <FiX size={17} />}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {playlistError && <p role="alert" className="text-xs text-red-300">{playlistError}</p>}
            {similarSongs?.songId === currentSongId && similarSongs.items.length > 0 && (
              <div>
                <p>Other songs with the same title and artist:</p>
                {similarSongs.items.map(item => (
                  <p key={item.id}>
                    Song #{item.id}: {item.playlists.length === 0 ? "No visible playlists" : item.playlists.map((playlist, index) => (
                      <span key={playlist.id}>{index > 0 && ", "}<Link href={`/playlists/${encodeURIComponent(playlist.slug)}`} prefetch={false} className="text-neon hover:underline">{playlist.title}</Link></span>
                    ))}
                  </p>
                ))}
                <p className="text-xs text-neutral-400">These are separate song records; matching titles do not confirm matching audio.</p>
              </div>
            )}
            {currentPlaylist && playlistsReady && !knownPlaylists.some(playlist => playlist.id === currentPlaylist.id) && (
              <button type="button" disabled={addingCurrentPlaylist} className="block text-neon hover:underline disabled:opacity-50" onClick={addToCurrentPlaylist}>
                {addingCurrentPlaylist ? "Adding..." : `+ Add to this playlist (${currentPlaylist.title})`}
              </button>
            )}
            <button
              type="button"
              className="text-neon hover:underline"
              onClick={() => addToPlaylistModal.onOpen(song)}>
              + Add to playlist
            </button>
            {needsPlaylist && (
              <p role="alert" className="text-xs text-red-300">Add this song to a playlist first.</p>
            )}
          </section>
        )}
        </div>
        <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-white/10 bg-elevated px-3 py-2 sm:px-4">
        <span className="mr-auto hidden text-xs text-neutral-400 sm:block">{needsPlaylist ? "Add this song to a playlist to save." : "Changes apply when saved."}</span>
        <button type="button" onClick={onClose} className="min-h-10 px-3 text-sm font-medium text-neutral-300 hover:text-white">Cancel</button>
        <Button disabled={isSaveDisabled} type="submit" className="min-h-10 w-auto min-w-28 rounded-none px-4 py-2">
          {isLoading ? "Saving..." : (
            <span className="inline-flex items-center justify-center gap-2">
              <span>Save</span>
              {!isSaveDisabled && (
                <span aria-hidden="true" title="Keyboard shortcut: Ctrl+Enter" className="inline-flex items-center gap-1 rounded border border-black/20 px-1.5 py-0.5 text-xs font-medium leading-none text-black/75">
                  <kbd>Ctrl</kbd><span>+</span><FiCornerDownLeft size={13} />
                </span>
              )}
              <span className="sr-only">Keyboard shortcut: Ctrl+Enter</span>
            </span>
          )}
        </Button>
        </footer>
      </form>
    </Modal>
  )
}

export default EditSongModal
