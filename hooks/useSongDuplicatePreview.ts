import { useEffect, useState } from "react"
import { readJsonBody } from "@/libs/errorText"
import type { SongUploadConflict } from "@/libs/songCreateGuard"

export type SelectedSongMetadata = { file: File; title: string; author: string; duration?: number }

type Preview = { metadata: SelectedSongMetadata; song: SongUploadConflict | null }

export function useSongDuplicatePreview(metadata: SelectedSongMetadata | null) {
  const [preview, setPreview] = useState<Preview | null>(null)

  useEffect(() => {
    if (!metadata?.title) return
    const { file, title, author, duration } = metadata
    const controller = new AbortController()

    const check = async () => {
      let song: SongUploadConflict | null = null

      try {
        const response = await fetch("/api/songs/duplicate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, author, size: file.size, duration }),
          signal: controller.signal,
        })
        const result = await readJsonBody<{ song: SongUploadConflict | null }>(response, "Check for matching songs")
        song = result.song
      } catch {
        // The upload route still verifies duplicates if the early check is unavailable.
      }

      if (!controller.signal.aborted) setPreview({ metadata, song })
    }

    void check()
    return () => controller.abort()
  }, [metadata])

  const updateSongTags = (id: number, tags: string[]) => {
    setPreview(current => current?.song?.id === id ? { ...current, song: { ...current.song, tags } } : current)
  }

  const current = preview?.metadata === metadata ? preview : null
  return { song: current?.song ?? null, isChecking: Boolean(metadata?.title && !current), updateSongTags }
}
