"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "react-hot-toast"

import useCreatePlaylistModal from "@/hooks/useCreatePlaylistModal"
import { useUser } from "@/app/providers/UserProvider"
import { PlaylistVisibility } from "@/types"
import { errorText, readJsonBody } from "@/libs/errorText"

import Button from "./Button"
import Input from "./Input"
import Modal from "./Modal"
import PlaylistCommerceFields from "./PlaylistCommerceFields"
import { normalizeYoutubePlaylist, parsePlaylistPrice } from "@/libs/commerceRules"

const visibilityOptions: PlaylistVisibility[] = ["public", "unlisted", "private"]

function useCreatePlaylistForm() {
  const router = useRouter()
  const createPlaylistModal = useCreatePlaylistModal()

  const { user } = useUser()

  const [title, setTitle] = useState("")
  const [prevIsOpen, setPrevIsOpen] = useState(createPlaylistModal.isOpen)

  if (createPlaylistModal.isOpen !== prevIsOpen) {
    setPrevIsOpen(createPlaylistModal.isOpen)
    if (createPlaylistModal.isOpen) setTitle(createPlaylistModal.initialTitle)
  }

  const [description, setDescription] = useState("")
  const [visibility, setVisibility] = useState<PlaylistVisibility>("public")
  const [isLoading, setIsLoading] = useState(false)
  const [price, setPrice] = useState("2")
  const [youtube, setYoutube] = useState("")

  const resetForm = () => {
    setTitle("")
    setDescription("")
    setVisibility("public")
    setPrice("2")
    setYoutube("")
  }

  const onChange = (open: boolean) => {
    if (!open) createPlaylistModal.onClose()
  }

  const handleCreatePlaylist = async () => {
    if (!user || user.is_anonymous) return

    if (!title.trim()) {
      toast.error("Add a playlist title first.")
      return
    }

    setIsLoading(true)

    try {
      const response = await fetch("/api/playlists/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title, description, visibility, price_cents: parsePlaylistPrice(Math.round(Number(price) * 100)),
          youtube_url: normalizeYoutubePlaylist(youtube), songs: [],
        }),
      })
      const { id, slug } = await readJsonBody<{ id: string; slug: string }>(response, "Create playlist")
      createPlaylistModal.setCreatedPlaylistId(id)
      toast.success("Playlist created.")
      createPlaylistModal.onClose()
      if (!createPlaylistModal.skipRedirect) router.push(`/playlists/${encodeURIComponent(slug)}`)
      router.refresh()
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  return {
    createPlaylistModal, title, setTitle, description, setDescription, visibility, setVisibility, price,
    setPrice, youtube, setYoutube, isLoading, resetForm, onChange, handleCreatePlaylist,
  }
}

const CreatePlaylistModal = () => {
  const {
    createPlaylistModal, title, setTitle, description, setDescription, visibility, setVisibility, price,
    setPrice, youtube, setYoutube, isLoading, resetForm, onChange, handleCreatePlaylist,
  } = useCreatePlaylistForm()

  return (
    <Modal
      title="Create playlist"
      description="Create a new playlist and choose who can open it."
      isOpen={createPlaylistModal.isOpen}
      contentClassName="overflow-y-auto"
      onChange={onChange}
      onExitComplete={() => {
        if (!createPlaylistModal.isOpen) resetForm()
      }}>
      <div className="flex flex-col gap-y-4">
        <Input value={title} aria-label="Playlist title" maxLength={200} disabled={isLoading} onChange={event => setTitle(event.target.value)} placeholder="Playlist title" />
        <textarea
          value={description}
          aria-label="Description"
          maxLength={5000}
          disabled={isLoading}
          onChange={event => setDescription(event.target.value)}
          placeholder="Description"
          rows={4}
          className="w-full rounded-md border border-transparent bg-elevated px-3 py-3 text-sm placeholder:text-neutral-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />
        <select
          value={visibility}
          aria-label="Visibility"
          disabled={isLoading}
          onChange={event => setVisibility(event.target.value as PlaylistVisibility)}
          className="w-full rounded-md border border-transparent bg-elevated px-3 py-3 text-sm capitalize focus:outline-none disabled:cursor-not-allowed disabled:opacity-50">
          {visibilityOptions.map(option => (
            <option key={option} value={option} className="capitalize">
              {option}
            </option>
          ))}
        </select>
        <PlaylistCommerceFields price={price} youtube={youtube} onPrice={setPrice} onYoutube={setYoutube} disabled={isLoading} />
        <Button disabled={isLoading || !title.trim() || !youtube.trim()} onClick={handleCreatePlaylist} className="rounded-md">
          Create playlist
        </Button>
      </div>
    </Modal>
  )
}

export default CreatePlaylistModal
