"use client"

import { useRef } from "react"
import { FiUploadCloud } from "react-icons/fi"
import { toast } from "react-hot-toast"

interface FileDropZoneProps {
  onFile: (file: File) => void
  hint?: string
}

// Click to browse. A dropped file is taken by FullScreenDropOverlay, wherever on the page it lands.
const FileDropZone = ({ onFile, hint = "MP3 recommended • pitch + reverb + bass in browser" }: FileDropZoneProps) => {
  const inputRef = useRef<HTMLInputElement>(null)

  const handleClick = () => {
    inputRef.current?.click()
  }

  const handleFile = (file: File | undefined) => {
    if (!file) return

    if (file.type.startsWith("audio/")) {
      onFile(file)
    } else {
      toast.error(`"${file.name}" is ${file.type || "no MIME type"}, not an audio file.`)
    }
  }

  return (
    <div
      onClick={handleClick}
      className="rounded-xl border-2 border-dashed border-white/10 bg-elevated/50 p-12 text-center cursor-pointer transition">
      <input
        ref={inputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0] || undefined)}
      />
      <div className="flex flex-col items-center gap-4">
        <FiUploadCloud size={48} className="text-neutral-400" />
        <p className="text-neutral-300">🎵 Drop an MP3 here or click to browse</p>
        <p className="text-neutral-500 text-xs">{hint}</p>
      </div>
    </div>
  )
}

export default FileDropZone
