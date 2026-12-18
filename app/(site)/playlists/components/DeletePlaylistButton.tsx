"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { FiTrash2 } from "react-icons/fi"
import { errorText, readHttpError } from "@/libs/errorText"
import { useAreYouSureModals } from "@/store/modals/useAreYouSureModals"

function useDeletePlaylist(id: string, title: string) {
  const router = useRouter()
  const { openModal } = useAreYouSureModals()
  const [busy, setBusy] = useState(false)
  const deletePending = useRef(false)

  const remove = async () => {
    if (deletePending.current) return
    deletePending.current = true

    try {
      if (!(await openModal("areYouSureDeletePlaylist", { title }))) return
      setBusy(true)
      const response = await fetch(`/api/playlists/${encodeURIComponent(id)}`, { method: "DELETE" })
      if (!response.ok) throw new Error(await readHttpError(response, "Delete playlist"))
      toast.success("Playlist deleted.")
      router.push("/playlists")
      router.refresh()
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      deletePending.current = false
      setBusy(false)
    }
  }

  return { busy, remove }
}

export default function DeletePlaylistButton({ id, title, disabled = false }: { id: string; title: string; disabled?: boolean }) {
  const { busy, remove } = useDeletePlaylist(id, title)

  return (
    <button type="button" disabled={disabled || busy} onClick={remove}
      className="inline-flex items-center gap-2 rounded-full border border-red-400/30 px-3 py-2 text-xs text-red-400 transition hover:bg-red-400/10 disabled:opacity-50">
      <FiTrash2 size={14} aria-hidden="true" />
      {busy ? "Deleting…" : "Delete playlist"}
    </button>
  )
}
