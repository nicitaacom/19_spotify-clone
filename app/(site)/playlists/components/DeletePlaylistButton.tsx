"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { FiTrash2 } from "react-icons/fi"
import { errorText } from "@/libs/errorText"
import supabaseClient from "@/libs/supabaseClient"
import { useAreYouSureModals } from "@/store/modals/useAreYouSureModals"

export default function DeletePlaylistButton({ id, title, disabled = false }: { id: string; title: string; disabled?: boolean }) {
  const router = useRouter()
  const { openModal } = useAreYouSureModals()
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    if (busy || !(await openModal("areYouSureDeletePlaylist", { title }))) return
    setBusy(true)
    try {
      const { data, error } = await supabaseClient.from("19_playlists").delete().eq("id", id).select("id").maybeSingle()
      if (error) throw error
      if (!data) throw new Error("Playlist could not be deleted. Check that you have permission.")
      toast.success("Playlist deleted.")
      router.push("/playlists")
      router.refresh()
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" disabled={disabled || busy} onClick={remove}
      className="inline-flex items-center gap-2 rounded-full border border-red-400/30 px-3 py-2 text-xs text-red-400 transition hover:bg-red-400/10 disabled:opacity-50">
      <FiTrash2 size={14} aria-hidden="true" />
      {busy ? "Deleting…" : "Delete playlist"}
    </button>
  )
}
