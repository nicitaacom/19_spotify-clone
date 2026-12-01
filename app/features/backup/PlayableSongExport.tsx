"use client"

import { useState } from "react"
import { create } from "zustand"
import { FiDownload } from "react-icons/fi"
import Button from "@/components/Button"
import Modal from "@/components/Modal"
import { errorText } from "@/libs/errorText"
import { exportPlayableSongs, type SongExportProgress } from "./exportPlayableSongs"
import { runTransfer, TransferProgress, useTransfer } from "./TransferProgress"

const useSongExport = create<{ open: boolean }>(() => ({ open: false }))

export function PlayableSongExport({ className }: { className: string }) {
  const active = useTransfer(state => state.active)
  return (
    <Button className={className} disabled={active} onClick={() => useSongExport.setState({ open: true })}>
      <FiDownload aria-hidden="true" /> Download available songs
    </Button>
  )
}

export function PlayableSongTransfer() {
  const open = useSongExport(state => state.open)
  const active = useTransfer(state => state.active)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<SongExportProgress | null>(null)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")

  const startExport = () => runTransfer(async () => {
    setBusy(true)
    setError("")
    setStatus("")
    setProgress(null)
    try {
      const { downloaded, skipped } = await exportPlayableSongs(setProgress)
      setStatus(`Archive ready with ${downloaded} ${downloaded === 1 ? "song" : "songs"}.${skipped ? ` ${skipped} unavailable ${skipped === 1 ? "file was" : "files were"} skipped.` : ""}`)
    } catch (error) {
      setStatus("")
      if (!(error instanceof DOMException && error.name === "AbortError")) setError(errorText(error))
    } finally {
      setBusy(false)
    }
  })

  const close = () => {
    if (busy) return
    setStatus("")
    setError("")
    useSongExport.setState({ open: false })
  }

  const processed = progress ? progress.downloaded + progress.skipped : 0
  const total = progress?.total ?? null

  return (
    <Modal isOpen={open} onChange={close} title="Download songs" description="Save available audio in an archive organized by playlist." isShowCloseButton={!busy}>
      {busy ? <TransferProgress label={total === null ? "Preparing song list…" : processed === total ? "Finishing archive…" : "Downloading songs…"}
        completed={processed} total={processed === total ? null : total} detail={total === null ? undefined : `${processed} of ${total} songs processed`} /> : (
        <Button className="w-full" disabled={active} onClick={startExport}>Download songs</Button>
      )}
      {status && <p className="mt-3 text-sm text-neutral-300" role="status">{status}</p>}
      {error && <p className="mt-3 text-sm text-red-300" role="alert">{error}</p>}
    </Modal>
  )
}
