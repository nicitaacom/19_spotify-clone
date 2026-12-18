"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "react-hot-toast"

import useAddToPlaylistModal from "@/hooks/useAddToPlaylistModal"
import useCreatePlaylistModal from "@/hooks/useCreatePlaylistModal"
import { PlaylistOption } from "@/types"
import { useUser } from "@/app/providers/UserProvider"
import useOwnerStore from "@/hooks/useOwnerStore"
import { errorText } from "@/libs/errorText"
import { addSongToPlaylist } from "@/libs/addSongToPlaylist"
import supabaseClient from "@/libs/supabaseClient"

import Button from "./Button"
import Modal from "./Modal"

function useModalPlaylists(isOpen: boolean, user: ReturnType<typeof useUser>["user"]) {
  const [playlists, setPlaylists] = useState<PlaylistOption[]>([])
  const [isLoading, setIsLoading] = useState(false)

  const resetKey = `${isOpen}:${user?.id ?? ""}`
  const [prevResetKey, setPrevResetKey] = useState(resetKey)

  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey)
    if (!isOpen || !user) setPlaylists([])
  }

  useEffect(() => {
    if (!isOpen || !user) return

    const fetchPlaylists = async () => {
      setIsLoading(true)

      const { data, error } = await supabaseClient
        .from("19_playlists")
        .select("id, slug, title, updated_at, visibility")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false })

      if (error) {
        toast.error(errorText(error))
      } else {
        setPlaylists(
          (data ?? []).map(playlist => ({
            id: String(playlist.id),
            slug: playlist.slug,
            title: playlist.title,
            updated_at: playlist.updated_at,
            visibility: playlist.visibility,
          })),
        )
      }

      setIsLoading(false)
    }

    fetchPlaylists()
  }, [isOpen, user])

  return { playlists, isLoading }
}

function useAddSongToPlaylist() {
  const router = useRouter()
  const addToPlaylistModal = useAddToPlaylistModal()

  const { user } = useUser()
  const { isOwner } = useOwnerStore()
  const canCreate = isOwner && Boolean(user && !user.is_anonymous)

  const { playlists, isLoading } = useModalPlaylists(addToPlaylistModal.isOpen, user)
  const [loadingPlaylistId, setLoadingPlaylistId] = useState<string>()

  const onChange = (open: boolean) => {
    if (!open) {
      addToPlaylistModal.onClose()
    }
  }

  const handleCreateShortcut = () => {
    addToPlaylistModal.onClose()
    useCreatePlaylistModal.getState().onOpen()
  }

  const handleAddToPlaylist = async (playlistId: string) => {
    if (!user || !addToPlaylistModal.song) {
      return
    }

    setLoadingPlaylistId(playlistId)

    try {
      await addSongToPlaylist(playlistId, addToPlaylistModal.song.id)

      toast.success("Added to playlist!")
      const addedPlaylist = playlists.find(playlist => playlist.id === playlistId)
      if (addedPlaylist) addToPlaylistModal.onAdded?.(addedPlaylist)
      addToPlaylistModal.onClose()
      router.refresh()
    } catch (error) {
      if ((error as { code?: string })?.code === "23505") {
        toast.error("This song is already in that playlist. Pick another playlist.")
        return
      }

      toast.error(errorText(error))
    } finally {
      setLoadingPlaylistId(undefined)
    }
  }

  return {
    addToPlaylistModal, canCreate, playlists, isLoading,
    loadingPlaylistId, onChange, handleCreateShortcut, handleAddToPlaylist,
  }
}

const AddToPlaylistModal = () => {
  const {
    addToPlaylistModal, canCreate, playlists, isLoading,
    loadingPlaylistId, onChange, handleCreateShortcut, handleAddToPlaylist,
  } = useAddSongToPlaylist()

  return (
    <Modal
      title={addToPlaylistModal.song ? `Add "${addToPlaylistModal.song.title}"` : "Add to playlist"}
      description={canCreate ? "Choose one of your playlists or create a new one." : "Choose one of your existing playlists."}
      isOpen={addToPlaylistModal.isOpen}
      onChange={onChange}
      titleClassName="break-words px-8"
      contentClassName="flex h-auto max-h-[calc(100dvh-2rem)] flex-col overflow-hidden md:max-h-[min(40rem,calc(100dvh-6rem))]"
      bodyClassName="flex h-auto min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {canCreate && (
          <Button className="shrink-0 bg-white text-black" onClick={handleCreateShortcut}>
            Create new playlist
          </Button>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
          {isLoading ? <p className="text-sm text-neutral-400">Loading your playlists...</p> : null}

          {!isLoading && playlists.length === 0 ? (
            <p className="text-sm text-neutral-400">You do not have any playlists yet.</p>
          ) : null}

          <div className="flex flex-col gap-2 pb-1">
            {playlists.map(playlist => (
              <button
                key={playlist.id}
                type="button"
                disabled={loadingPlaylistId === playlist.id}
                onClick={() => handleAddToPlaylist(playlist.id)}
                className="flex shrink-0 items-center justify-between gap-3 rounded-md border border-white/10 px-4 py-3 text-left transition hover:border-neon/30 hover:bg-elevated/40 disabled:cursor-not-allowed disabled:opacity-50">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-white">{playlist.title}</span>
                  <span className="block text-xs capitalize text-neutral-400">{playlist.visibility}</span>
                </span>
                <span className="shrink-0 text-sm font-medium text-neon/80">{loadingPlaylistId === playlist.id ? "Adding..." : "Add"}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}

export default AddToPlaylistModal
