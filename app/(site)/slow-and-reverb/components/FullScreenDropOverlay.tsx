"use client"

import { useEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { FiUploadCloud } from "react-icons/fi"
import { toast } from "react-hot-toast"

interface FullScreenDropOverlayProps {
  isDragging: boolean
  onFile: (file: File) => void
}

export default function FullScreenDropOverlay({ isDragging, onFile }: FullScreenDropOverlayProps) {
  const onFileRef = useRef(onFile)

  useEffect(() => {
    onFileRef.current = onFile
  })

  // The drop lands on the page, never on the hint. Releasing the button moves the mouse first, that hides
  // the hint, and a drop on a removed element never arrives: the browser then opens the file in a new tab.
  useEffect(() => {
    const openDroppedFile = (event: DragEvent) => {
      const file = event.dataTransfer?.files?.[0]
      if (!file) return

      if (file.type.startsWith("audio/")) {
        onFileRef.current(file)
      } else {
        toast.error(`"${file.name}" is ${file.type || "no MIME type"}, not an audio file.`)
      }
    }

    window.addEventListener("drop", openDroppedFile)
    return () => window.removeEventListener("drop", openDroppedFile)
  }, [])

  if (!isDragging) return null

  // in document.body: inside the page it is under the player bar
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[9999]">
      <div className="absolute inset-8 rounded-xl border-2 border-dashed border-neon/50 bg-dark-base/80 backdrop-blur-sm flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-neutral-300">
          <FiUploadCloud size={48} className="text-neon" />
          <p className="text-lg">Drop your audio file anywhere</p>
        </div>
      </div>
    </div>,
    document.body,
  )
}
