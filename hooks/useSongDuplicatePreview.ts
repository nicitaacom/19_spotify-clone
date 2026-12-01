import { useEffect, useState } from "react"
import { readJsonBody } from "@/libs/errorText"
import type { SongUploadConflict } from "@/libs/songCreateGuard"

type Preview = { file: File; title: string; author: string; song: SongUploadConflict | null }

export function useSongDuplicatePreview(file: File | undefined, title: string, author: string, duration?: number) {
  const [preview, setPreview] = useState<Preview | null>(null)

  useEffect(() => {
    if (!file || !title) return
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
      if (!controller.signal.aborted) setPreview({ file, title, author, song })
    }
    const timer = window.setTimeout(check, 200)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [file, title, author, duration])

  const current = preview?.file === file && preview?.title === title && preview?.author === author ? preview : null
  return { song: current?.song ?? null, isChecking: Boolean(file && title && !current) }
}
