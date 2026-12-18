"use client"

import Button from "@/components/Button"
import { useUser } from "@/app/providers/UserProvider"
import useCreatePlaylistModal from "@/hooks/useCreatePlaylistModal"

const PlaylistsPageActions = () => {
  const { user } = useUser()
  if (!user || user.is_anonymous) return null

  return <Button className="w-full max-w-[220px]" onClick={() => useCreatePlaylistModal.getState().onOpen()}>Create playlist</Button>
}

export default PlaylistsPageActions
