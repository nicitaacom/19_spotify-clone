"use client"
import { useSyncExternalStore } from "react"

import AuthModal from "../../components/AuthModal"
import AddToPlaylistModal from "../../components/AddToPlaylistModal"
import CreatePlaylistModal from "../../components/CreatePlaylistModal"
import { DbBackupModal } from "@/app/features/backup/DbBackupModal"
import { SiteBackupModal } from "@/app/features/backup/SiteBackupModal"
import { PlayableSongTransfer } from "@/app/features/backup/PlayableSongExport"
import { TransferGuard } from "@/app/features/backup/TransferProgress"
import { useUser } from "@/app/providers/UserProvider"
import EditSongModal from "../../components/EditSongModal"
import SuggestSongEditModal from "../../components/SuggestSongEditModal"
import SearchCtrlKModal from "../../components/SearchCtrlKModal"
import AddASongModal from "../../components/AddASongModal"
import { AreYouSureModalsProvider } from "../../components/modals/AreYouSureModalsProvider"

const emptySubscribe = () => () => {}

export default function ModalProvider({ isOwner }: { isOwner: boolean }) {
  const { user } = useUser()
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )

  if (!isMounted) {
    return null
  }

  const canAdminister = isOwner && Boolean(user && !user.is_anonymous)

  return (
    <>
      <SearchCtrlKModal isOwner={isOwner} />
      <AuthModal />
      {canAdminister && <CreatePlaylistModal />}
      <AddToPlaylistModal />
      <TransferGuard />
      <PlayableSongTransfer />
      <SiteBackupModal canAdminister={canAdminister} />
      {canAdminister && <DbBackupModal />}
      <EditSongModal />
      <SuggestSongEditModal />
      {canAdminister && <AddASongModal />}
      <AreYouSureModalsProvider />
    </>
  )
}
