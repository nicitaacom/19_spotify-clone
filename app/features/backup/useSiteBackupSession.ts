import { useEffect, useRef } from "react"
import { readJob, type SiteBackupJob, type SiteBackupSession } from "./siteBackupClient"

const key = "music-site-backup-job"

export function useSiteBackupSession(open: boolean, onJob: (job: SiteBackupJob) => void) {
  const persisted = useRef<SiteBackupSession | null>(null)

  useEffect(() => {
    if (!open || persisted.current) return

    try {
      const session = JSON.parse(sessionStorage.getItem(key) ?? "null") as SiteBackupSession | null
      if (!session?.job?.id || !session.statusToken) return
      persisted.current = session
      void readJob(session).then(job => {
        if (persisted.current === session) onJob(job)
      }, () => {
        if (persisted.current === session) persisted.current = null
      })
    } catch {
      // Session storage is optional when the browser restricts storage access.
    }
  }, [open, onJob])

  const remember = (session: SiteBackupSession | null) => {
    persisted.current = session

    try {
      if (session) sessionStorage.setItem(key, JSON.stringify(session))
      else sessionStorage.removeItem(key)
    } catch {
      // The current tab can still track the job in memory.
    }
  }

  return { persisted, remember }
}
