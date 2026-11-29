"use client"

import Button from "@/components/Button"
import { useUser } from "@/hooks/useUser"
import useCreatePlaylistModal from "@/hooks/useCreatePlaylistModal"

const PlaylistsPageActions = () => {
  const { user } = useUser()
  const createPlaylistModal = useCreatePlaylistModal()
  if (!user || user.is_anonymous) return null

  return <Button className="w-full max-w-[220px]" onClick={() => createPlaylistModal.onOpen()}>Create playlist</Button>
}

export default PlaylistsPageActions
