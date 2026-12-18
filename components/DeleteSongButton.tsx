"use client"

import { MouseEvent, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { FiTrash2 } from "react-icons/fi"
import { twMerge } from "tailwind-merge"

import { Song } from "@/types"
import { errorText, readHttpError } from "@/libs/errorText"
import { useAreYouSureModals } from "@/store/modals/useAreYouSureModals"
import useDeletedSongs from "@/hooks/useDeletedSongs"

interface DeleteSongButtonProps {
  song: Song
  className?: string
  iconClassName?: string
  size?: number
  disabled?: boolean
  onDeleted?: (songId: string) => void
  nativeConfirmation?: boolean
  ariaLabel?: string
}

function useDeleteSong(song: Song, nativeConfirmation: boolean, onDeleted?: DeleteSongButtonProps["onDeleted"]) {
  const router = useRouter()
  const [isDeleting, setIsDeleting] = useState(false)
  const deleteGuard = useRef(false)

  const handleDelete = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()

    if (deleteGuard.current) return
    deleteGuard.current = true
    setIsDeleting(true)

    try {
      const modalState = useAreYouSureModals.getState()

      if (nativeConfirmation) {
        if (!window.confirm(`Permanently delete "${song.title}"? It will be removed from all playlists.`)) return
      } else {
        const confirmed = await modalState.openModal("areYouSureDeleteSong", { title: song.title })
        if (!confirmed) return
      }

      const response = await fetch(`/api/songs/${song.id}/delete`, { method: "DELETE" })
      if (!response.ok) throw new Error(await readHttpError(response, `Delete song ${song.id}`))

      useDeletedSongs.getState().markDeleted(String(song.id))
      onDeleted?.(song.id)
      router.refresh()
      toast.success(`"${song.title}" deleted.`)
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      deleteGuard.current = false
      setIsDeleting(false)
    }
  }

  return { isDeleting, handleDelete }
}

const DeleteSongButton: React.FC<DeleteSongButtonProps> = ({ song, className, iconClassName, size = 15, disabled = false, onDeleted, nativeConfirmation = false, ariaLabel }) => {
  const { isDeleting, handleDelete } = useDeleteSong(song, nativeConfirmation, onDeleted)

  return (
    <button
      type="button"
      aria-label={ariaLabel ?? `Delete ${song.title}`}
      title="Delete song permanently"
      disabled={disabled || isDeleting}
      className={twMerge("cursor-pointer transition hover:text-red-400", className)}
      onClick={handleDelete}>
      <FiTrash2 className={iconClassName} size={size} />
    </button>
  )
}

export default DeleteSongButton
