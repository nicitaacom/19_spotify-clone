"use client"

import { useRef, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { FiArrowUp, FiArrowDown, FiX } from "react-icons/fi"
import { PlaylistDetail, PlaylistVisibility } from "@/types"
import CoverImage from "@/components/CoverImage"
import EditModal from "@/components/EditModal"
import Input from "@/components/Input"
import PlaylistCommerceFields from "@/components/PlaylistCommerceFields"
import { normalizeYoutubePlaylist, parsePlaylistPrice } from "@/libs/commerceRules"
import { errorText, readJsonBody } from "@/libs/errorText"
import { getSupabasePublicUrl } from "@/libs/helpers"
import supabaseClient from "@/libs/supabaseClient"
import { useAreYouSureModals } from "@/store/modals/useAreYouSureModals"
import DeletePlaylistButton from "./DeletePlaylistButton"


function usePlaylistEditForm(playlist: PlaylistDetail, onClose: () => void) {
  const router = useRouter()
  const { currentModalId: confirmationModalId } = useAreYouSureModals()
  const confirmationOpen = confirmationModalId !== null
  const commerce = playlist.commerce
  const owner = Boolean(commerce?.can_manage)
  const submitGuard = useRef(false)
  const [title, setTitle] = useState(playlist.title)
  const [description, setDescription] = useState(playlist.description ?? "")
  const [visibility, setVisibility] = useState<PlaylistVisibility>(playlist.visibility)
  const [price, setPrice] = useState(String((commerce?.price_cents ?? 200) / 100))
  const [youtube, setYoutube] = useState(commerce?.youtube_url ?? "")
  const [songs, setSongs] = useState(playlist.songs)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const move = (index: number, direction: number) => {
    const next = [...songs]
    const [song] = next.splice(index, 1)
    next.splice(index + direction, 0, song)
    setSongs(next)
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitGuard.current || !title.trim() || confirmationOpen) return
    submitGuard.current = true
    setBusy(true)
    setError("")

    try {
      if (owner) {
        const priceCents = parsePlaylistPrice(Math.round(Number(price) * 100))
        const youtubeUrl = normalizeYoutubePlaylist(youtube)
        const response = await fetch("/api/playlists/manage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: playlist.id,
            title,
            description,
            visibility,
            price_cents: priceCents,
            youtube_url: youtubeUrl,
            songs: songs.map(item => ({ id: item.song.id, is_paid: Boolean(item.song.is_paid) })),
            removed_songs: playlist.songs
              .filter(item => !songs.some(s => s.song_id === item.song_id))
              .map(item => item.song_id),
          }),
        })
        await readJsonBody<{ error?: string }>(response, "Update playlist")
      } else {
        const { error: detailsError } = await supabaseClient
          .from("19_playlists")
          .update({
            title: title.trim(),
            description: description.trim() || null,
            visibility,
            updated_at: new Date().toISOString(),
          })
          .eq("id", playlist.id)
        if (detailsError) throw detailsError
        const removed = playlist.songs
          .filter(item => !songs.some(s => s.song_id === item.song_id))
          .map(item => Number(item.song_id))

        if (removed.length) {
          const { error: removeError } = await supabaseClient
            .from("19_playlist_songs")
            .delete()
            .eq("playlist_id", playlist.id)
            .in("song_id", removed)
          if (removeError) throw removeError
        }

        if (songs.length) {
          const response = await fetch(`/api/playlists/${encodeURIComponent(playlist.id)}/order`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ songIds: songs.map(item => item.song_id) }),
          })
          await readJsonBody(response, "Reorder playlist")
        }
      }

      toast.success("Playlist updated.")
      router.refresh()
      onClose()
    } catch (error) {
      setError(errorText(error))
    } finally {
      submitGuard.current = false
      setBusy(false)
    }
  }

  return {
    confirmationOpen, owner, title, setTitle, description, setDescription, visibility,
    setVisibility, price, setPrice, youtube, setYoutube, songs, setSongs, busy, error, move,
    save,
  }
}

export default function PlaylistEditor({ playlist, onClose }: { playlist: PlaylistDetail; onClose: () => void }) {
  const {
    confirmationOpen, owner, title, setTitle, description, setDescription, visibility,
    setVisibility, price, setPrice, youtube, setYoutube, songs, setSongs, busy, error, move,
    save,
  } = usePlaylistEditForm(playlist, onClose)
  const coverUrl = getSupabasePublicUrl("images", playlist.cover_image_path)

  return (
    <EditModal
      isOpen
      title="Edit playlist"
      description="Update playlist details, access, and tracks"
      onClose={onClose}
      onSubmit={save}
      isSaving={busy}
      saveDisabled={!title.trim()}
      closeDisabled={busy}
      saveShortcutPaused={confirmationOpen}>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain md:grid md:grid-rows-[minmax(0,1fr)_minmax(9rem,30%)] md:overflow-hidden">
        <div className="flex shrink-0 flex-col md:grid md:min-h-0 md:shrink md:grid-cols-[minmax(300px,38%)_minmax(0,1fr)]">
          <fieldset aria-label="Playlist details" disabled={busy} className="min-w-0 space-y-2.5 border-b border-white/10 p-3 md:min-h-0 md:overflow-y-auto md:border-b-0 md:border-r md:p-4">
            <label className="block space-y-1 text-sm text-neutral-300">
              <span>Title</span>
              <Input value={title} required maxLength={200} className="py-2" onChange={e => setTitle(e.target.value)} />
            </label>
            <label className="block space-y-1 text-sm text-neutral-300">
              <span>Description</span>
              <textarea
                value={description}
                maxLength={5000}
                onChange={e => setDescription(e.target.value)}
                rows={3}
                className="block w-full min-w-0 resize-y rounded-md border border-white/10 bg-elevated px-3 py-2 focus:border-neon/50 focus:outline-none focus:ring-1 focus:ring-neon/30"
              />
            </label>
            <label className="block space-y-1 text-sm text-neutral-300">
              <span>Visibility</span>
              <select
                value={visibility}
                onChange={e => setVisibility(e.target.value as PlaylistVisibility)}
                className="w-full min-w-0 rounded-md border border-white/10 bg-elevated px-3 py-2 focus:border-neon/50 focus:outline-none focus:ring-1 focus:ring-neon/30">
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </label>
            {owner && (
              <>
                <PlaylistCommerceFields compact price={price} youtube={youtube} onPrice={setPrice} onYoutube={setYoutube} />
                <p className="text-xs text-neutral-400">
                  Playlists with at least one paid track can be purchased at this price. Price changes only affect new purchases.
                </p>
              </>
            )}
            <div className="space-y-2 border-t border-white/10 pt-2.5">
              <DeletePlaylistButton id={playlist.id} title={playlist.title} disabled={busy} />
              <p className="text-xs text-neutral-400">
                Playlists with purchases can be unlisted and closed to new sales, but cannot be deleted or made private.
              </p>
            </div>
          </fieldset>
          <section aria-label="Cover preview" className="flex min-h-[13rem] min-w-0 items-center justify-center bg-black md:min-h-0">
            {coverUrl ? (
              <div className="relative aspect-square h-auto max-h-[min(55vw,320px)] w-[min(55vw,320px)] max-w-full md:h-[min(75%,320px)] md:w-auto">
                <CoverImage key={coverUrl} src={coverUrl} alt="Playlist cover preview" fill sizes="320px" unoptimized className="object-contain" />
              </div>
            ) : (
              <p className="text-sm text-neutral-300">No cover image</p>
            )}
          </section>
        </div>
        <fieldset aria-label="Playlist tracks" disabled={busy} className="min-w-0 shrink-0 space-y-3 border-t border-white/10 bg-surface p-3 text-sm text-neutral-300 md:min-h-0 md:shrink md:overflow-y-auto md:p-4">
          <h3 className="font-semibold text-white">Tracks · {songs.length}</h3>
          {!songs.length && <p>Add songs from the library after saving this playlist.</p>}
          <ul className="space-y-1.5">
            {songs.map((item, index) => (
              <li key={item.song_id} className="flex min-w-0 items-center gap-0.5 border-b border-white/10 bg-elevated/40 pl-3 sm:gap-2">
                <span className="min-w-0 flex-1 break-words py-2">{item.song.title}</span>
                {owner && (
                  <select
                    aria-label={`Access for ${item.song.title}`}
                    value={item.song.is_paid ? "paid" : "free"}
                    onChange={e =>
                      setSongs(
                        songs.map(s =>
                          s.song_id === item.song_id
                            ? { ...s, song: { ...s.song, is_paid: e.target.value === "paid" } }
                            : s
                        )
                      )
                    }
                    className="shrink-0 rounded border border-white/10 bg-surface p-1.5 text-xs sm:p-2">
                    <option value="free">Free</option>
                    <option value="paid">Paid</option>
                  </select>
                )}
                <button
                  type="button"
                  aria-label={`Move ${item.song.title} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-md hover:bg-white/10 disabled:opacity-25 disabled:hover:bg-transparent sm:w-10">
                  <FiArrowUp />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${item.song.title} down`}
                  disabled={index === songs.length - 1}
                  onClick={() => move(index, 1)}
                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-md hover:bg-white/10 disabled:opacity-25 disabled:hover:bg-transparent sm:w-10">
                  <FiArrowDown />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${item.song.title}`}
                  onClick={() => setSongs(songs.filter(s => s.song_id !== item.song_id))}
                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-md hover:bg-white/10 disabled:opacity-25 disabled:hover:bg-transparent sm:w-10 text-neutral-400 hover:text-red-300">
                  <FiX />
                </button>
              </li>
            ))}
          </ul>
        </fieldset>
      </div>
      {error && <p role="alert" className="max-h-24 shrink-0 overflow-y-auto break-words border-t border-white/10 px-3 py-2 text-sm text-red-300 sm:px-4">{error}</p>}
    </EditModal>
  )
}
