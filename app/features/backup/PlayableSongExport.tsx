"use client"

import { useState } from "react"
import { FiDownload } from "react-icons/fi"
import Button from "@/components/Button"
import { errorText } from "@/libs/errorText"
import { exportPlayableSongs } from "./exportPlayableSongs"

export function PlayableSongExport({ className }: { className: string }) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")

  const startExport = async () => {
    setBusy(true)
    setError("")
    setStatus("Preparing songs…")
    try {
      const { downloaded, skipped } = await exportPlayableSongs(progress => {
        setStatus(`Downloaded ${progress.downloaded} ${progress.downloaded === 1 ? "song" : "songs"}…`)
      })
      setStatus(`Saved ${downloaded} ${downloaded === 1 ? "song" : "songs"}.${skipped ? ` ${skipped} unavailable ${skipped === 1 ? "file was" : "files were"} skipped.` : ""}`)
    } catch (error) {
      setStatus("")
      if (!(error instanceof DOMException && error.name === "AbortError")) setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <Button className={className} disabled={busy} onClick={startExport}>
        <FiDownload aria-hidden="true" /> {busy ? "Exporting songs…" : "Export available songs"}
      </Button>
      {status && <p className="mt-2 text-xs text-neutral-300" role="status">{status}</p>}
      {error && <p className="mt-2 text-xs text-red-300" role="alert">{error}</p>}
    </div>
  )
}
