import { readJsonBody } from "@/libs/errorText"

const endpoint = "/api/backup/site"
const chunkSize = 8 * 1024 * 1024
const finalStages = ["uploading", "review", "ready", "restored", "failed"]

export type BackupStage = "uploading" | "review" | "ready" | "restored" | "failed" | "preparing" | "capturing" | "packaging" | "validating" | "staging" | "activating" | "checking" | "rolling_back"
export type SiteBackupJob = {
  id: string
  kind: "export" | "import"
  stage: BackupStage
  completed: number
  total: number | null
  createdAt?: string
  destination?: string
  size?: number
  error?: string
}
export type SiteBackupSession = { job: SiteBackupJob; statusToken: string; fileName?: string; fileModified?: number }

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export async function beginSiteBackup(kind: SiteBackupJob["kind"], file?: File) {
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, size: file?.size }) })
  const session = await readJsonBody<SiteBackupSession>(response, kind === "export" ? "Prepare backup" : "Begin restore")
  return { ...session, fileName: file?.name, fileModified: file?.lastModified }
}

export function archiveUrl(job: SiteBackupJob) {
  return `${endpoint}/${job.id}/download`
}

export async function readJob(session: SiteBackupSession) {
  const response = await fetch(`${endpoint}/${session.job.id}`, { headers: { "X-Backup-Status-Token": session.statusToken }, cache: "no-store" })
  return (await readJsonBody<{ job: SiteBackupJob }>(response, "Check backup progress")).job
}

export async function waitForJob(session: SiteBackupSession, onJob: (job: SiteBackupJob) => void) {
  let failures = 0

  for (;;) {
    let job: SiteBackupJob

    try {
      job = await readJob(session)
      failures = 0
    } catch (error) {
      failures++
      if (failures >= 5) throw error
      await wait(1500)
      continue
    }

    onJob(job)
    if (finalStages.includes(job.stage)) return job
    await wait(1000)
  }
}

export async function uploadArchive(session: SiteBackupSession, file: File, onJob: (job: SiteBackupJob) => void) {
  let job = await readJob(session)
  let retries = 0

  while (job.stage === "uploading" && job.completed < file.size) {
    const body = file.slice(job.completed, job.completed + chunkSize)

    try {
      const response = await fetch(`${endpoint}/${job.id}/upload`, {
        method: "PUT", headers: { "X-Backup-Offset": String(job.completed), "X-Backup-Length": String(body.size) }, body,
      })
      job = (await readJsonBody<{ job: SiteBackupJob }>(response, "Upload backup chunk")).job
      retries = 0
    } catch (error) {
      if (++retries >= 3) throw error
      await wait(1000)
      job = await readJob(session)
    }

    onJob(job)
  }

  return waitForJob(session, onJob)
}

export async function activateBackup(session: SiteBackupSession) {
  const response = await fetch(`${endpoint}/${session.job.id}/activate`, { method: "POST", headers: { "X-Backup-Confirm": "replace" } })
  return (await readJsonBody<{ job: SiteBackupJob }>(response, "Restore full backup")).job
}

export async function cancelRestore(session: SiteBackupSession) {
  const response = await fetch(`${endpoint}/${session.job.id}`, { method: "DELETE" })
  await readJsonBody(response, "Cancel restore")
}
