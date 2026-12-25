"use client"

import { useRef, useState } from "react"
import Button from "@/components/Button"
import Modal from "@/components/Modal"
import { errorText } from "@/libs/errorText"
import { exportPlayableSongs, type SongExportProgress } from "./exportPlayableSongs"
import { runTransfer, TransferProgress } from "./TransferProgress"
import useDbBackupModal from "./useDbBackupModal"

const canceledBecause = (why: string) => new DOMException(`Export canceled: ${why}`, "AbortError")

function usePlayableSongExport() {
  const { songExportOpen, setSongExportOpen, transferActive: active } = useDbBackupModal()
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<SongExportProgress | null>(null)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const exportController = useRef<AbortController | null>(null)

  const startExport = () => runTransfer(async () => {
    const controller = new AbortController()
    exportController.current = controller
    const cancelOnPageExit = () => controller.abort(canceledBecause("this page was closed or reloaded before the archive was finished."))
    window.addEventListener("pagehide", cancelOnPageExit, { once: true })
    setBusy(true)
    setError("")
    setStatus("")
    setProgress(null)

    try {
      const result = await exportPlayableSongs(setProgress, controller.signal)

      if ("pickerError" in result) {
        setStatus(`No archive was made: the “Save as” window was closed, or your browser refused the file. Browser message: ${result.pickerError}`)
        return
      }

      const { downloaded, skipped, savedToFile } = result
      const message = savedToFile ? "Archive saved" : "Download started"
      const downloadHint = savedToFile ? "" : " Check your browser’s downloads for the archive."
      setStatus(`${message} with ${downloaded} ${downloaded === 1 ? "song" : "songs"}.${downloadHint}${skipped ? ` ${skipped} unavailable ${skipped === 1 ? "file was" : "files were"} skipped.` : ""}`)
    } catch (error) {
      if (controller.signal.aborted) setStatus((controller.signal.reason as DOMException).message)
      else setError(errorText(error))
    } finally {
      window.removeEventListener("pagehide", cancelOnPageExit)
      exportController.current = null
      setBusy(false)
    }
  })

  const cancelExport = () => exportController.current?.abort(canceledBecause("you pressed Cancel export."))

  const close = () => {
    if (busy) return
    setStatus("")
    setError("")
    if (songExportOpen) setSongExportOpen(false)
  }

  return { songExportOpen, active, busy, progress, status, error, startExport, cancelExport, close }
}

export function PlayableSongTransfer() {
  const { songExportOpen, active, busy, progress, status, error, startExport, cancelExport, close } = usePlayableSongExport()
  const processed = progress ? progress.downloaded + progress.skipped : 0
  const total = progress?.total ?? null

  return (
    <Modal isOpen={songExportOpen} onChange={close} title="Download songs" description="Save available audio in an archive organized by playlist." isShowCloseButton={!busy}>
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
