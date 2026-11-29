import { useRouter } from "next/navigation"
import { TbPlaylist } from "react-icons/tb"
import { AiOutlinePlus } from "react-icons/ai"
import { FiEdit2 } from "react-icons/fi"

import { useUser } from "@/hooks/useUser"
import useUploadModal from "@/hooks/useUploadModal"
import useEditSongModal from "@/hooks/useEditSongModal"
import useOwnerStore from "@/hooks/useOwnerStore"
import useDeletedSongs from "@/hooks/useDeletedSongs"
import { Song } from "@/types"
import AddToPlaylistButton from "./AddToPlaylistButton"
import MediaItem from "./MediaItem"
import useOnPlay from "@/hooks/useOnPlay"

interface LibraryProps {
  songs: Song[]
}

const Library = ({ songs }: LibraryProps) => {
  const router = useRouter()
  const uploadModal = useUploadModal()
  const editSongModal = useEditSongModal()
  const { user } = useUser()
  const { isOwner } = useOwnerStore()
  const canUpload = isOwner && Boolean(user && !user.is_anonymous)
  const deletedIds = useDeletedSongs(state => state.ids)
  const visibleSongs = songs.filter(song => !deletedIds.has(String(song.id)))

  const onPlay = useOnPlay(visibleSongs)

  return (
    <div className="flex flex-col ">
      <div className="sticky top-0 z-10 flex items-center justify-between rounded-t-lg bg-surface px-5 py-4">
        <div className="inline-flex items-center gap-2">
          <TbPlaylist className="text-neutral-400" size={26} />
          <p className="text-neutral-400 font-medium text-md">Your library</p>
        </div>
        {canUpload && (
          <button
            className="grid h-8 w-8 place-items-center rounded-md text-neutral-400 transition hover:bg-neon/10 hover:text-neon focus-visible:outline-neon"
            type="button"
            aria-label="Upload song"
            onClick={uploadModal.onOpen}>
            <AiOutlinePlus size={20} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="mx-3 rounded-md border border-neon/20 bg-neon/5 px-3 py-2 text-xs font-medium text-neon/80">
        {`Best songs from the last ${new Date().getFullYear() - 2022} years of listening to music`}
      </div>
      <div className="mt-3 flex flex-col gap-y-2 px-3">
        {visibleSongs.map(song => (
          <div key={song.id} className="flex items-center gap-x-3">
            <div className="flex-1 min-w-0">
              <MediaItem onClick={(id: string) => onPlay(id)} data={song} />
            </div>
            {canUpload ? (
              <button
                type="button"
                aria-label={`Edit ${song.title}`}
                className="edit-icon-button grid h-9 w-9 shrink-0 place-items-center rounded-md"
                onClick={event => {
                  event.stopPropagation()
                  editSongModal.onOpen(song, () => router.refresh())
                }}>
                <FiEdit2 size={22} />
              </button>
            ) : (
              <AddToPlaylistButton song={song} />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

export default Library
