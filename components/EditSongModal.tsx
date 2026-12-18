"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { FieldValues, SubmitHandler, useForm, useWatch } from "react-hook-form"
import toast from "react-hot-toast"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { FiX } from "react-icons/fi"

import useAddToPlaylistModal from "@/hooks/useAddToPlaylistModal"
import useEditSongModal from "@/hooks/useEditSongModal"
import useOwnerStore from "@/hooks/useOwnerStore"
import { useCurrentPlaylist } from "@/hooks/useCurrentPlaylist"
import { useUser } from "@/app/providers/UserProvider"
import { addSongToPlaylist } from "@/libs/addSongToPlaylist"
import { errorText, httpErrorMessage } from "@/libs/errorText"
import { fetchBilingualSongTags } from "@/libs/fetchBilingualSongTags"
import { MAX_SONG_TAGS, songTagsWithDraft } from "@/libs/songTags"
import { getSupabasePublicUrl } from "@/libs/helpers"
import type { Song } from "@/types"

import AccessCheckbox from "./AccessCheckbox"
import CoverImage from "./CoverImage"
import EditModal from "./EditModal"
import Input from "./Input"
import { SongTagsInput } from "./SongTagsInput"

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
    return () => {
      if (reader.readyState === FileReader.LOADING) reader.abort()
    }
  }, [file])

  return file && preview?.file === file ? preview.url : getSupabasePublicUrl("images", song?.image_path)
}

function useEditSongPlaylists(
  { song, isOpen, playlistId, currentPlaylist: suppliedPlaylist }: ReturnType<typeof useEditSongModal.getState>,
  isOwner: boolean,
  isLoading: boolean,
  router: ReturnType<typeof useRouter>,
) {
  const [addingCurrentPlaylist, setAddingCurrentPlaylist] = useState(false)
  const [removingPlaylistId, setRemovingPlaylistId] = useState<string | null>(null)
  const [songPlaylistRows, setSongPlaylistRows] = useState<{
    songId: string
    complete: boolean
    items: { id: string; slug: string; title: string; canRemove: boolean }[]
  } | null>(null)
  const { user } = useUser()

  const routePlaylist = useCurrentPlaylist(isOpen && isOwner && !suppliedPlaylist, user?.id)
  const currentPlaylist = suppliedPlaylist ?? (routePlaylist ? { ...routePlaylist, canRemove: true } : null)
  const addToPlaylistModal = useAddToPlaylistModal()
  const addToPlaylistOpen = addToPlaylistModal.isOpen
  const localPlaylists = songPlaylistRows && songPlaylistRows.songId === song?.id ? songPlaylistRows : null
  const knownPlaylists =
    localPlaylists?.items ?? song?.edit_context?.playlists ?? (playlistId && currentPlaylist ? [currentPlaylist] : [])
  const playlistsReady = Boolean(song?.edit_context || localPlaylists?.complete)
  const needsPlaylist = isOwner && playlistsReady && knownPlaylists.length === 0
  const activePlaylistId =
    playlistId && (knownPlaylists.some(playlist => playlist.id === playlistId) || (!playlistsReady && !localPlaylists))
      ? playlistId
      : undefined

  const addToCurrentPlaylist = async () => {
    if (!song || !currentPlaylist || addingCurrentPlaylist) return
    setAddingCurrentPlaylist(true)

    try {
      await addSongToPlaylist(currentPlaylist.id, song.id)
      toast.success("Added to playlist!")
      setSongPlaylistRows({ songId: song.id, complete: playlistsReady, items: [...knownPlaylists, currentPlaylist] })
      router.refresh()
    } catch (error) {
      if ((error as { code?: string })?.code === "23505") {
        toast.error("This song is already in that playlist. Choose another playlist.")
        setSongPlaylistRows({ songId: song.id, complete: playlistsReady, items: [...knownPlaylists, currentPlaylist] })
      } else toast.error(errorText(error))
    } finally {
      setAddingCurrentPlaylist(false)
    }
  }

  const removeFromPlaylist = async (playlist: { id: string; title: string }) => {
    if (!song || removingPlaylistId || isLoading) return

    if (!window.confirm(`Remove "${song.title}" from "${playlist.title}"? The uploaded song will remain in My Songs.`))
      return

    setRemovingPlaylistId(playlist.id)

    try {
      const response = await fetch(
        `/api/playlists/${encodeURIComponent(playlist.id)}/songs/${encodeURIComponent(song.id)}`,
        { method: "DELETE" },
      )
      const bodyText = await response.text()

      if (!response.ok)
        throw new Error(
          httpErrorMessage({
            action: "Remove song from playlist",
            status: response.status,
            statusText: response.statusText,
            url: response.url,
            bodyText,
            contentType: response.headers.get("content-type") ?? "",
          }),
        )

      setSongPlaylistRows({
        songId: song.id,
        complete: playlistsReady,
        items: knownPlaylists.filter(item => item.id !== playlist.id),
      })

      toast.success("Song removed from playlist.")
      router.refresh()
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setRemovingPlaylistId(null)
    }
  }

  const openAddToPlaylist = () => {
    if (!song) return

    addToPlaylistModal.onOpen(song, playlist => {
      setSongPlaylistRows({
        songId: song.id,
        complete: playlistsReady,
        items: [
          ...knownPlaylists.filter(item => item.id !== playlist.id),
          {
            ...playlist,
            canRemove: true
          },
        ],
      })
    })
  }

  return {
    activePlaylistId, addToPlaylistOpen, addingCurrentPlaylist, addToCurrentPlaylist,
    currentPlaylist, knownPlaylists, needsPlaylist, openAddToPlaylist, playlistsReady,
    removeFromPlaylist, removingPlaylistId, setSongPlaylistRows,
  }
}

function useEditSongForm() {
  const router = useRouter()
  const submitGuard = useRef(false)
  const modal = useEditSongModal()
  const { isOpen, song, onUpdate, onClose } = modal
  const [isLoading, setIsLoading] = useState(false)
  const { isOwner } = useOwnerStore()
  const [tagDraft, setTagDraft] = useState<{ songId: string; tags: string[] } | null>(null)
  const { setSongPlaylistRows, ...playlists } = useEditSongPlaylists(modal, isOwner, isLoading, router)
  const { activePlaylistId, knownPlaylists, needsPlaylist } = playlists
  const canEditTags = isOwner && Array.isArray(song?.tags)
  const tags = tagDraft && tagDraft.songId === song?.id ? tagDraft.tags : (song?.tags ?? [])

  const { register, handleSubmit, reset, control, setValue } = useForm<FieldValues>({
    defaultValues: { title: "", author: "", image: null, isPaid: false, requiresLogin: false },
  })

  const isPaid = Boolean(useWatch({ control, name: "isPaid" }))
  const requiresLogin = Boolean(useWatch({ control, name: "requiresLogin" }))
  const imageFiles = useWatch({ control, name: "image" }) as FileList | null
  const coverPreview = useCoverPreview(song, imageFiles)

  useLayoutEffect(() => {
    if (song)
      reset({
        title: song.title,
        author: song.author,
        image: null,
        isPaid: Boolean(song.is_paid),
        requiresLogin: Boolean(song.requires_login),
      })
  }, [song, reset])

  const resetEditState = () => {
    reset()
    setTagDraft(null)
    setSongPlaylistRows(null)
  }

  const handleTagsChange = (nextTags: string[]) => {
    if (song) setTagDraft({ songId: song.id, tags: nextTags })
  }

  const onSubmit: SubmitHandler<FieldValues> = async (values, event) => {
    if (!song || submitGuard.current) return
    const title = values.title.trim()
    const author = values.author.trim()

    if (!title) {
      toast.error("Title is required.")
      return
    }

    if (!author) {
      toast.error("Author is required.")
      return
    }

    if (needsPlaylist) {
      toast.error("Add this song to a playlist first.")
      return
    }

    submitGuard.current = true
    setIsLoading(true)
    let imagePath = song.image_path
    let submittedTags = tags
    let loginRestricted = song.login_restricted

    try {
      const form = event?.target instanceof HTMLFormElement ? event.target : null

      if (canEditTags) {
        const tagInput = form?.querySelector<HTMLInputElement>("[data-song-tags-input]")
        const editedTags = songTagsWithDraft(
          tags,
          tagInput?.value ?? "",
          Number(tagInput?.dataset.insertIndex ?? tags.length),
        )
        const unchanged =
          editedTags.length === song.tags?.length && editedTags.every((tag, index) => tag === song.tags?.[index])
        submittedTags = unchanged ? editedTags : await fetchBilingualSongTags(editedTags)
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
        throw new Error(
          httpErrorMessage({
            action: `Update song ${song.id}`,
            status: response.status,
            statusText: response.statusText,
            url: response.url,
            bodyText,
            contentType: response.headers.get("content-type") ?? "",
          }),
        )
      }

      const body = JSON.parse(bodyText) as { image_path?: string; login_restricted?: boolean }
      imagePath = body.image_path ?? imagePath
      loginRestricted =
        body.login_restricted ?? (activePlaylistId && values.requiresLogin ? true : song.login_restricted)
    } catch (error) {
      toast.error(errorText(error))
      return
    } finally {
      submitGuard.current = false
      setIsLoading(false)
    }

    toast.success("Song updated.")
    onUpdate?.({
      ...song,
      title,
      author,
      image_path: imagePath,
      ...(canEditTags ? { tags: submittedTags } : {}),
      ...(song.edit_context ? { edit_context: { ...song.edit_context, playlists: knownPlaylists } } : {}),
      is_paid: activePlaylistId ? Boolean(values.isPaid) : song.is_paid,
      requires_login: activePlaylistId ? Boolean(values.requiresLogin) : song.requires_login,
      login_restricted: loginRestricted,
    })
    router.refresh()
    onClose()
  }

  return {
    ...playlists, canEditTags, coverPreview, handleSubmit, handleTagsChange, isLoading,
    isOpen, isOwner, isPaid, onClose, onSubmit, register, requiresLogin, resetEditState, setValue, song, tags,
  }
}

const EditSongModal = () => {
  const {
    activePlaylistId, addToPlaylistOpen, addingCurrentPlaylist, addToCurrentPlaylist, canEditTags, coverPreview,
    currentPlaylist, handleSubmit, handleTagsChange, isLoading, isOpen, isOwner, isPaid, knownPlaylists, needsPlaylist,
    onClose, onSubmit, openAddToPlaylist, playlistsReady, register, removeFromPlaylist, removingPlaylistId,
    requiresLogin, resetEditState, setValue, song, tags,
  } = useEditSongForm()

  return (
    <EditModal
      title="Edit song"
      description="Update the song details"
      heading={song ? `Edit song · #${song.id}` : "Edit song"}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={event => {
        const submit = handleSubmit(onSubmit)
        return submit(event)
      }}
      isSaving={isLoading}
      saveDisabled={removingPlaylistId !== null || needsPlaylist}
      saveShortcutPaused={addToPlaylistOpen}
      footerMessage={needsPlaylist ? "Add this song to a playlist to save." : undefined}
      onExitComplete={() => {
        if (!isOpen) resetEditState()
      }}>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain md:grid md:grid-rows-[minmax(0,1fr)_minmax(9rem,30%)] md:overflow-hidden">
        <div className="flex shrink-0 flex-col md:grid md:min-h-0 md:shrink md:grid-cols-[minmax(300px,38%)_minmax(0,1fr)]">
          <section
            aria-label="Song details"
            className="min-w-0 space-y-2.5 border-b border-white/10 p-3 md:overflow-y-auto md:border-b-0 md:border-r md:p-4">
            <label className="block space-y-1 text-sm text-neutral-300">
              <span>Title</span>
              <Input
                id="title"
                className="py-2"
                disabled={isLoading}
                {...register("title", { required: true })}
                placeholder="Song title"
              />
            </label>
            <label className="block space-y-1 text-sm text-neutral-300">
              <span>Artist</span>
              <Input
                id="author"
                className="py-2"
                disabled={isLoading}
                {...register("author", { required: true })}
                placeholder="Song author"
              />
            </label>
            {canEditTags && (
              <SongTagsInput
                key={song?.id}
                id="edit-song-tags"
                value={tags}
                onChange={handleTagsChange}
                disabled={isLoading}
                maxTags={MAX_SONG_TAGS}
                compact
              />
            )}
            {isOwner && song && !canEditTags && (
              <p className="text-xs text-neutral-400">Tags are unavailable. Refresh the page to load them.</p>
            )}
            <label className="block min-w-0 space-y-1 text-sm text-neutral-300">
              <span>Replace cover image (optional)</span>
              <Input
                id="image"
                className="py-2"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif"
                disabled={isLoading}
                {...register("image")}
              />
            </label>
            {activePlaylistId && (
              <div className="space-y-2 border-t border-white/10 pt-2.5">
                <AccessCheckbox
                  compact
                  checked={isPaid}
                  disabled={isLoading}
                  onChange={checked => setValue("isPaid", checked)}
                  label="This is paid song"
                  description="Listeners must purchase this playlist."
                />
                <AccessCheckbox
                  compact
                  checked={requiresLogin}
                  disabled={isLoading}
                  onChange={checked => setValue("requiresLogin", checked)}
                  label="Require login to listen"
                  description="Listeners must sign in; no payment required unless paid is also selected."
                />
                <p className="text-xs text-neutral-500">
                  Paid applies to this playlist. Login applies wherever this song appears.
                </p>
              </div>
            )}
          </section>
          <section
            aria-label="Cover preview"
            className="flex min-h-[13rem] min-w-0 items-center justify-center bg-black md:min-h-0">
            {coverPreview ? (
              <div className="relative aspect-square h-auto max-h-[min(55vw,320px)] w-[min(55vw,320px)] max-w-full md:h-[min(75%,320px)] md:w-auto">
                <CoverImage
                  key={coverPreview}
                  src={coverPreview}
                  alt="Song cover preview"
                  fill
                  sizes="320px"
                  unoptimized
                  className="object-contain"
                />
              </div>
            ) : (
              <div className="text-center">
                <p className="text-sm text-neutral-300">No cover image</p>
                <p className="mt-1 text-xs text-neutral-500">Choose a cover image</p>
              </div>
            )}
          </section>
        </div>
        {isOwner && song && (
          <section
            aria-label="Song playlists"
            className="shrink-0 space-y-3 border-t border-white/10 bg-surface p-4 text-sm text-neutral-300 md:min-h-0 md:shrink md:overflow-y-auto">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="font-semibold text-white">Playlists</h3>
              <span className="text-xs text-neutral-400">Song #{song.id}</span>
            </div>
            {!playlistsReady && knownPlaylists.length === 0 ? (
              <p>Playlist information unavailable.</p>
            ) : knownPlaylists.length === 0 ? (
              <p>No playlists yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {knownPlaylists.map(playlist => (
                  <li
                    key={playlist.id}
                    className="flex min-w-0 items-center gap-2 border-b border-white/10 bg-elevated/40 pl-3">
                    <Link
                      href={`/playlists/${encodeURIComponent(playlist.slug)}`}
                      prefetch={false}
                      className="min-w-0 flex-1 break-words py-2 text-neon hover:underline">
                      {playlist.title}
                    </Link>
                    {playlist.canRemove && (
                      <button
                        type="button"
                        aria-label={`Remove from ${playlist.title}`}
                        title={`Remove from ${playlist.title}`}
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
            {!playlistsReady && knownPlaylists.length > 0 && (
              <p role="alert" className="text-xs text-neutral-400">
                Other playlists are unavailable. Refresh the page to load them.
              </p>
            )}
            {song.edit_context && song.edit_context.similarSongs.length > 0 && (
              <div>
                <p>Other songs with the same title and artist:</p>
                {song.edit_context.similarSongs.map(item => (
                  <p key={item.id}>
                    Song #{item.id}:{" "}
                    {item.playlists.length === 0
                      ? "No visible playlists"
                      : item.playlists.map((playlist, index) => (
                          <span key={playlist.id}>
                            {index > 0 && ", "}
                            <Link
                              href={`/playlists/${encodeURIComponent(playlist.slug)}`}
                              prefetch={false}
                              className="text-neon hover:underline">
                              {playlist.title}
                            </Link>
                          </span>
                        ))}
                  </p>
                ))}
                <p className="text-xs text-neutral-400">
                  These are separate song records; matching titles do not confirm matching audio.
                </p>
              </div>
            )}
            {currentPlaylist && !knownPlaylists.some(playlist => playlist.id === currentPlaylist.id) && (
              <button
                type="button"
                disabled={addingCurrentPlaylist}
                className="block text-neon hover:underline disabled:opacity-50"
                onClick={addToCurrentPlaylist}>
                {addingCurrentPlaylist ? "Adding..." : `+ Add to this playlist (${currentPlaylist.title})`}
              </button>
            )}
            <button
              type="button"
              className="text-neon hover:underline"
              onClick={openAddToPlaylist}>
              + Add to playlist
            </button>
            {needsPlaylist && (
              <p role="alert" className="text-xs text-red-300">
                Add this song to a playlist first.
              </p>
            )}
          </section>
        )}
      </div>
    </EditModal>
  )
}

export default EditSongModal
