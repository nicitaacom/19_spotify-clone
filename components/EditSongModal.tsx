"use client"

import { useEffect, useRef, useState } from "react"
import { FieldValues, SubmitHandler, useForm, useWatch } from "react-hook-form"
import toast from "react-hot-toast"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { FiCornerDownLeft } from "react-icons/fi"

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
import type { Song } from "@/types"

import AccessCheckbox from "./AccessCheckbox"
import Modal from "./Modal"
import Input from "./Input"
import Button from "./Button"
import { SongTagsInput } from "./SongTagsInput"

const SAVE_SONG_HOTKEY_MODIFIERS: Array<"ctrl"> = ["ctrl"]

function useSongDetails(
  isOpen: boolean,
  isOwner: boolean,
  canEditTags: boolean,
  song: Song | null,
  playlistNonce: number,
  setSongPlaylistRows: React.Dispatch<React.SetStateAction<{ songId: string; items: { id: string; slug: string; title: string }[] } | null>>,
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
  const formRef = useRef<HTMLFormElement>(null)
  const submitGuard = useRef(false)
  const [playlistNonce, setPlaylistNonce] = useState(0)
  const [playlistError, setPlaylistError] = useState("")
  const [songPlaylistRows, setSongPlaylistRows] = useState<{ songId: string; items: { id: string; slug: string; title: string }[] } | null>(null)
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
  const isSaveDisabled = isLoading || (isOwner && (!playlistsReady || needsPlaylist))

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
      if (playlistId) {
        formData.append("playlistId", playlistId)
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
    onUpdate?.({ ...song, title, author, image_path: imagePath, ...(canEditTags ? { tags: submittedTags } : {}), is_paid: playlistId ? Boolean(values.isPaid) : song.is_paid, requires_login: playlistId ? Boolean(values.requiresLogin) : song.requires_login })
    router.refresh()
    onChange(false)
  }

  return (
    <Modal
      title="Edit song"
      description="Update the song details"
      isOpen={isOpen}
      onChange={onChange}
      onExitComplete={() => {
        if (!isOpen) resetEditState()
      }}>
      <form
        ref={formRef}
        onSubmit={event => {
          const submit = handleSubmit(onSubmit)
          return submit(event)
        }}
        className="flex flex-col gap-y-4">
        <Input
          id="title"
          disabled={isLoading}
          {...register("title", { required: true })}
          placeholder="Song title"
        />
        <Input
          id="author"
          disabled={isLoading}
          {...register("author", { required: true })}
          placeholder="Song author"
        />
        {canEditTags && <SongTagsInput key={song?.id} id="edit-song-tags" value={tags} onChange={handleTagsChange} disabled={isLoading} />}
        {isOwner && song && (
          <div className="space-y-2 text-sm text-neutral-300">
            <p>
              In playlists (song #{song.id}):{" "}
              {!playlistsReady ? (playlistError ? "Unavailable" : "Loading...") : knownPlaylists.length === 0 ? "None" : null}
              {knownPlaylists.map((playlist, index) => (
                <span key={playlist.id}>
                  {index > 0 && ", "}
                  <Link href={`/playlists/${playlist.slug}`} prefetch={false} className="text-neon hover:underline">{playlist.title}</Link>
                </span>
              ))}
            </p>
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
          </div>
        )}
        <label className="block space-y-2 text-sm">
          <span>Replace cover image (optional)</span>
          <Input id="image" type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" disabled={isLoading} {...register("image")} />
        </label>
        {playlistId && (
          <div className="space-y-2">
            <AccessCheckbox checked={isPaid} disabled={isLoading} onChange={checked => setValue("isPaid", checked)} label="This is paid song" description="Listeners must purchase this playlist." />
            <AccessCheckbox checked={requiresLogin} disabled={isLoading} onChange={checked => setValue("requiresLogin", checked)} label="Require login to listen" description="Listeners must sign in; no payment required unless paid is also selected." />
            <p className="text-xs text-neutral-500">Paid applies to this playlist. Login applies wherever this song appears.</p>
          </div>
        )}
        <Button disabled={isSaveDisabled} type="submit" className="rounded-md">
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
      </form>
    </Modal>
  )
}

export default EditSongModal
