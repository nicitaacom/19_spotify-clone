import Image from "next/image"
import { useRouter } from "next/navigation"
import { useState } from "react"

import type { SongRequestMedia } from "@/libs/songRequestInput"

export default function SongRequestPreview({ media, title }: { media: SongRequestMedia | null; title: string }) {
  const router = useRouter()
  const [unavailable, setUnavailable] = useState(false)
  const showPreviewError = () => setUnavailable(true)

  if (!media || unavailable) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-400">
        <span>Preview unavailable.</span>
        <button className="text-neon underline-offset-2 hover:underline" type="button" onClick={router.refresh}>Refresh preview</button>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <Image src={media.cover.url} unoptimized width={64} height={64} alt={`Cover for ${title}`}
        className="h-16 w-16 rounded-md object-cover" onError={showPreviewError} />
      <audio aria-label={`Preview ${title}`} controls preload="none" src={media.audio.url}
        className="w-72 min-w-0 max-w-full" onError={showPreviewError} />
    </div>
  )
}
