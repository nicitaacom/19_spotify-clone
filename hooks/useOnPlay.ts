import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { Song } from "@/types"
import { errorText, httpErrorMessage } from "@/libs/errorText"
import usePlayer from "./usePlayer"
import useAuthModal from "./useAuthModal"

let playbackRequest = 0
let pendingPlayback: AbortController | null = null
const ACCESS_BATCH_SIZE = 500
const ACCESS_CONCURRENCY = 3

const useOnPlay = (songs: Song[], onLocked?: (id: string) => boolean | void, playlistId?: string) => {
  const router = useRouter()

  return async (id: string, autoplay = true) => {
    const player = usePlayer.getState()
    const authModal = useAuthModal.getState()
    id = String(id)
    const request = ++playbackRequest
    pendingPlayback?.abort()
    pendingPlayback = null

    if (player.activeId === id) {
      if (autoplay && !player.isLoading) player.requestPlaybackCommand(player.isPlaying ? "pause" : "play")
      return
    }

    const controller = new AbortController()
    pendingPlayback = controller
    const abortOnPageExit = () => controller.abort()
    window.addEventListener("pagehide", abortOnPageExit, { once: true })

    try {
      const access: Record<string, Pick<Song, "can_play" | "is_paid" | "requires_login" | "login_required" | "unlock_slug">> = {}
      let nextStart = 0

      const loadBatch = async () => {
        while (nextStart < songs.length && !controller.signal.aborted) {
          const start = nextStart
          nextStart += ACCESS_BATCH_SIZE
          const response = await fetch("/api/songs/access", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ids: songs.slice(start, start + ACCESS_BATCH_SIZE).map(s => String(s.id)),
              ...(playlistId ? { playlist_id: playlistId } : {}),
            }),
            signal: controller.signal,
          })
          const bodyText = await response.text()

          if (!response.ok) {
            throw new Error(httpErrorMessage({
              action: "Song access",
              status: response.status,
              statusText: response.statusText,
              url: response.url,
              bodyText,
              contentType: response.headers.get("content-type") ?? "",
            }))
          }

          const body = bodyText ? JSON.parse(bodyText) as { access?: typeof access } : {}
          Object.assign(access, body.access)
        }
      }

      const workers = Math.min(ACCESS_CONCURRENCY, Math.ceil(songs.length / ACCESS_BATCH_SIZE))
      await Promise.all(Array.from({ length: workers }, loadBatch))
      if (controller.signal.aborted || request !== playbackRequest) return

      if (!access[id]?.can_play) {
        if (access[id]?.login_required) {
          toast("Sign in to listen to this song.")
          authModal.onOpen()
          return
        }

        if (onLocked) {
          const handled = onLocked(id)
          const notHandled = handled === false
          if (!notHandled) return
        }

        if (access[id]?.unlock_slug) router.push(`/playlists/${access[id].unlock_slug}#playlist-access`)
        else toast.error("This song is locked. Open its original playlist to check availability.")

        return
      }

      const queue = songs.map(s => ({ ...s, id: String(s.id), ...access[String(s.id)] })).filter(s => s.can_play)
      player.startPlayback(id, queue, playlistId, autoplay)
    } catch (error) {
      if (controller.signal.aborted || request !== playbackRequest) return
      controller.abort()
      toast.error(errorText(error))
    } finally {
      window.removeEventListener("pagehide", abortOnPageExit)
      if (request === playbackRequest) pendingPlayback = null
    }
  }
}

export default useOnPlay
