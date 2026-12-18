"use client"

import { useRef, useState } from "react"
import { create } from "zustand"
import { FiDownload } from "react-icons/fi"
import Button from "@/components/Button"
import Modal from "@/components/Modal"
import { errorText } from "@/libs/errorText"
import { exportPlayableSongs, type SongExportProgress } from "./exportPlayableSongs"
import { runTransfer, TransferProgress } from "./TransferProgress"
import useDbBackupModal from "./useDbBackupModal"

const useSongExport = create<{ open: boolean }>(() => ({ open: false }))

export function PlayableSongExport({ className }: { className: string }) {
  const { transferActive: active } = useDbBackupModal()
  return (
    <Button className={className} disabled={active} onClick={() => useSongExport.setState({ open: true })}>
      <FiDownload aria-hidden="true" /> Download available songs
    </Button>
  )
}

export function PlayableSongTransfer() {
  const { open } = useSongExport()
  const { transferActive: active } = useDbBackupModal()
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<SongExportProgress | null>(null)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const exportController = useRef<AbortController | null>(null)

  const startExport = () => runTransfer(async () => {
    const controller = new AbortController()
    exportController.current = controller
    const cancelOnPageExit = () => controller.abort()
    window.addEventListener("pagehide", cancelOnPageExit, { once: true })
    setBusy(true)
    setError("")
    setStatus("")
    setProgress(null)
    try {
      const result = await exportPlayableSongs(setProgress, controller.signal)
      if (!result) {
        setStatus("Export canceled.")
        return
      }
      const { downloaded, skipped, savedToFile } = result
      const message = savedToFile ? "Archive saved" : "Download started"
      const downloadHint = savedToFile ? "" : " Check your browser’s downloads for the archive."
      setStatus(`${message} with ${downloaded} ${downloaded === 1 ? "song" : "songs"}.${downloadHint}${skipped ? ` ${skipped} unavailable ${skipped === 1 ? "file was" : "files were"} skipped.` : ""}`)
    } catch (error) {
      if (controller.signal.aborted) setStatus("Export canceled.")
      else setError(errorText(error))
    } finally {
      window.removeEventListener("pagehide", cancelOnPageExit)
      exportController.current = null
      setBusy(false)
    }
  })

  const cancelExport = () => exportController.current?.abort()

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
      {busy ? (
        <>
          <TransferProgress label={total === null ? "Preparing song list…" : processed === total ? "Finishing .tar.gz archive…" : "Downloading songs…"}
            completed={processed} total={processed === total ? null : total} detail={total === null ? undefined : `${processed} of ${total} songs processed`} />
          <Button className="mt-3 w-full" onClick={cancelExport}>Cancel export</Button>
        </>
      ) : (
        <Button className="w-full" disabled={active} onClick={startExport}>Download songs</Button>
      )}
      {status && <p className="mt-3 text-sm text-neutral-300" role="status">{status}</p>}
      {error && <p className="mt-3 text-sm text-red-300" role="alert">{error}</p>}
    </Modal>
  )
}
