"use client"

import { useAreYouSureModals } from "@/store/modals/useAreYouSureModals"
import { useModalAnimation } from "@/hooks/useModalAnimation"
import { AreYouSureModal } from "./AreYouSureModal"

// Renders whichever "are you sure?" confirmation is active. Each modal is gated by useModalAnimation
// so it stays mounted through its exit animation. Copy for each id lives here; callers just
// openModal(id, data) and await the result.
export function AreYouSureModalsProvider() {
  const { isOpen, modalData } = useAreYouSureModals()

  const shouldRenderDeletePlaylist = useModalAnimation(isOpen.areYouSureDeletePlaylist)
  const shouldRenderDeleteSong = useModalAnimation(isOpen.areYouSureDeleteSong)
  const shouldRenderLogout = useModalAnimation(isOpen.areYouSureLogout)

  return (
    <>
      {shouldRenderDeletePlaylist && (
        <AreYouSureModal
          isOpen={isOpen.areYouSureDeletePlaylist}
          label="Delete playlist?"
          requiredConfirmation="DELETE PLAYLIST"
          message={
            <>
              This permanently deletes only the playlist{" "}
              <span className="font-semibold text-white">“{modalData.areYouSureDeletePlaylist?.title}”</span>. Its songs stay in your library.
            </>
          }
        />
      )}

      {shouldRenderDeleteSong && (
        <AreYouSureModal
          isOpen={isOpen.areYouSureDeleteSong}
          label="Delete song?"
          requiredConfirmation="DELETE PERMANENTLY"
          message={
            <>
              This permanently deletes{" "}
              <span className="font-semibold text-white">{modalData.areYouSureDeleteSong?.title}</span> from the library, all playlists, and storage. This
              cannot be undone.
            </>
          }
        />
      )}

      {shouldRenderLogout && (
        <AreYouSureModal
          isOpen={isOpen.areYouSureLogout}
          label="Log out?"
          message="You'll need to sign in again to access your library."
          confirmLabel="Log out"
        />
      )}
    </>
  )
}
