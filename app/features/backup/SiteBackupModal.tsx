"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { FiDownload, FiUpload } from "react-icons/fi"
import Button from "@/components/Button"
import Modal from "@/components/Modal"
import { errorText, readHttpError, readJsonBody } from "@/libs/errorText"
import { openArchiveFile } from "./downloadBlob"
import { SITE_BACKUP_ENDPOINT, uploadArchive, waitForJob, type BackupStage, type SiteBackupJob, type SiteBackupSession } from "./siteBackupClient"
import { runTransfer, TransferProgress } from "./TransferProgress"
import useDbBackupModal from "./useDbBackupModal"
import { useSiteBackupSession } from "./useSiteBackupSession"

async function beginSiteBackup(kind: SiteBackupJob["kind"], file?: File) {
  const response = await fetch(SITE_BACKUP_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, size: file?.size }) })
  const session = await readJsonBody<SiteBackupSession>(response, kind === "export" ? "Prepare backup" : "Begin restore")
  return { ...session, fileName: file?.name, fileModified: file?.lastModified }
}

function archiveUrl(job: SiteBackupJob) {
  return `${SITE_BACKUP_ENDPOINT}/${job.id}/download`
}

async function activateBackup(session: SiteBackupSession) {
  const response = await fetch(`${SITE_BACKUP_ENDPOINT}/${session.job.id}/activate`, { method: "POST", headers: { "X-Backup-Confirm": "replace" } })
  return (await readJsonBody<{ job: SiteBackupJob }>(response, "Restore full backup")).job
}

async function cancelRestore(session: SiteBackupSession) {
  const response = await fetch(`${SITE_BACKUP_ENDPOINT}/${session.job.id}`, { method: "DELETE" })
  await readJsonBody(response, "Cancel restore")
}

const stages: Record<BackupStage, string> = {
  preparing: "Preparing full backup…", capturing: "Copying database and storage…", packaging: "Encrypting and signing the archive…",
  uploading: "Uploading backup…", validating: "Verifying archive…", staging: "Preparing restored data…",
  activating: "Switching database and storage…", checking: "Checking the restored site…", rolling_back: "Bringing the previous site back…",
  review: "Ready to restore", ready: "Full backup ready", restored: "Full backup restored", failed: "Backup operation failed",
}

function formatBytes(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"]
  const index = Math.min(units.length - 1, bytes > 0 ? Math.floor(Math.log(bytes) / Math.log(1024)) : 0)
  return `${(bytes / 1024 ** index).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${units[index]}`
}

function useSiteBackupTransfer(canAdminister: boolean) {
  const modal = useDbBackupModal()
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [job, setJob] = useState<SiteBackupJob | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [status, setStatus] = useState("")
  const [downloading, setDownloading] = useState<number | null>(null)

  const { persisted, remember } = useSiteBackupSession(modal.isOpen && !modal.legacy && canAdminister, setJob)

  const store = (session: SiteBackupSession) => {
    remember(session)
    setJob(session.job)
  }

  const reset = () => {
    remember(null)
    setJob(null)
    setError("")
    setStatus("")
  }

  const run = (action: () => Promise<void>) => runTransfer(async () => {
    setBusy(true)
    setError("")
    setStatus("")

    try {
      await action()
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  })

  const prepare = () => run(async () => {
    setJob(null)
    const session = await beginSiteBackup("export")
    store(session)
    await waitForJob(session, setJob)
  })

  const selectArchive = (file: File) => run(async () => {
    if (!file.name.toLowerCase().endsWith(".musicbackup")) throw new Error("Choose a .musicbackup archive created by Download full backup.")
    let session = persisted.current

    if (job?.stage === "uploading" && session) {
      if (file.name !== session.fileName || file.size !== job.size || file.lastModified !== session.fileModified) throw new Error("Select the same archive to resume the upload.")
    } else {
      session = await beginSiteBackup("import", file)
      store(session)
    }

    await uploadArchive(session, file, setJob)
  })

  const restore = () => run(async () => {
    const session = persisted.current
    if (!session) return
    setJob(await activateBackup(session))
    const restored = await waitForJob(session, setJob)
    if (restored.stage === "restored") router.refresh()
  })

  const download = () => run(async () => {
    if (!job) return
    const name = `music-site-${job.createdAt?.replace(/[:.]/g, "-")}.musicbackup`
    const url = archiveUrl(job)
    setDownloading(0)

    try {
      const target = await openArchiveFile(name, "Full site backup", ".musicbackup", "application/octet-stream")

      if (!target) {
        const link = document.createElement("a")
        link.href = url
        link.download = name
        document.body.appendChild(link)
        link.click()
        link.remove()
        setStatus("Download started. Watch its progress in your browser’s downloads.")
        return
      }

      let completed = 0

      try {
        const response = await fetch(url)
        if (!response.ok || !response.body) throw new Error(await readHttpError(response, "Download full backup"))
        await response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            completed += chunk.byteLength
            setDownloading(completed)
            controller.enqueue(chunk)
          },
          flush() {
            if (completed !== job.size) throw new Error("The backup download was incomplete. Try again.")
          },
        })).pipeTo(target)
      } catch (cause) {
        await target.abort().catch(() => undefined)
        throw cause
      }

      setStatus("Full backup saved.")
    } finally {
      setDownloading(null)
    }
  })

  const cancel = () => run(async () => {
    if (persisted.current) await cancelRestore(persisted.current)
    reset()
  })

  const label = downloading !== null ? "Downloading full backup…" : job ? stages[job.stage] : "Starting backup job…"
  const completed = downloading ?? job?.completed ?? 0
  const total = downloading !== null ? job?.size : job?.total
  const progressed = job && !["ready", "restored", "failed", "review", "uploading"].includes(job.stage)
  const detail = total ? `${formatBytes(Math.min(completed, total))} of ${formatBytes(total)}` : undefined
  const open = modal.isOpen && !modal.legacy && (canAdminister || busy || Boolean(job))

  const handleClose = () => {
    if (!busy) modal.onClose()
  }

  const checkProgress = () => run(async () => {
    if (persisted.current) await waitForJob(persisted.current, setJob)
  })

  return {
    open, inputRef, job, busy, error, status, label, completed, total, detail, progressed,
    handleClose, selectArchive, checkProgress, prepare, download, reset, cancel, restore,
  }
}

export function SiteBackupModal({ canAdminister }: { canAdminister: boolean }) {
  const {
    open, inputRef, job, busy, error, status, label, completed, total, detail, progressed,
    handleClose, selectArchive, checkProgress, prepare, download, reset, cancel, restore,
  } = useSiteBackupTransfer(canAdminister)

  return (
    <Modal isOpen={open} onChange={handleClose} title="Backup & Restore"
      description="Back up or restore the complete database and all stored media." isShowCloseButton={!busy}>
      <div className="space-y-4">
        <input ref={inputRef} type="file" accept=".musicbackup" className="hidden" onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (file) selectArchive(file)
        }} />
        {busy && <TransferProgress label={label} completed={completed} total={total} detail={detail} />}
        {!busy && progressed && <Button className="w-full" onClick={checkProgress}>Check backup progress</Button>}
        {!busy && canAdminister && (!job || job.stage === "failed" || job.stage === "restored") && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-300">The site enters maintenance while backup data is captured or a verified restore is applied.</p>
            <Button className="w-full" onClick={prepare}><FiDownload aria-hidden="true" className="mr-2 inline" />Download full backup</Button>
            <Button className="w-full" onClick={() => inputRef.current?.click()}><FiUpload aria-hidden="true" className="mr-2 inline" />Restore full backup</Button>
          </div>
        )}
        {!busy && job?.stage === "ready" && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-300">Full backup ready{job.size ? ` (${formatBytes(job.size)})` : ""}. The site is back online.</p>
            <Button className="w-full" disabled={!canAdminister} onClick={download}>Save backup archive</Button>
            <button type="button" className="text-sm text-neutral-300 underline" onClick={reset}>New backup or restore</button>
          </div>
        )}
        {!busy && job?.stage === "uploading" && canAdminister && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-300">{detail} uploaded. Select the same archive to resume.</p>
            <Button className="w-full" onClick={() => inputRef.current?.click()}>Resume upload</Button>
            <button type="button" className="text-sm text-neutral-300 underline" onClick={cancel}>Cancel restore</button>
          </div>
        )}
        {!busy && job?.stage === "review" && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-300">Restore the backup from {job.createdAt && new Date(job.createdAt).toLocaleString()} to <strong>{job.destination ?? "this site"}</strong>.</p>
            <p className="text-sm text-amber-300">This replaces the entire database and all media. Changes made after the backup will be removed.</p>
            <Button className="w-full bg-red-700 text-white hover:bg-red-600" disabled={!canAdminister} onClick={restore}>Replace database and media</Button>
            <button type="button" disabled={!canAdminister} className="text-sm text-neutral-300 underline" onClick={cancel}>Cancel restore</button>
          </div>
        )}
        {!busy && job?.stage === "restored" && <p className="text-sm text-green-300" role="status">Full backup restored. Sign in again if your session expired.</p>}
        {!busy && (error || job?.error) && <p className="break-words text-sm text-red-300" role="alert">{error || job?.error}</p>}
        {status && <p className="text-sm text-neutral-300" role="status">{status}</p>}
        {!busy && !progressed && canAdminister && (
          <button type="button" className="text-sm text-neutral-300 underline" onClick={() => {
            const backupModalState = useDbBackupModal.getState()
            if (backupModalState.legacy === false) backupModalState.setLegacy(true)
          }}>Legacy table and file backups</button>
        )}
      </div>
    </Modal>
  )
}
