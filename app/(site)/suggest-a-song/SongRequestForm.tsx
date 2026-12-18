"use client"

import { handleAuthAction } from "@/app/utils/handleAuthAction"
import Button from "@/components/Button"
import useIsIframeAuth from "@/hooks/useIsIframeAuth"
import { useUser } from "@/app/providers/UserProvider"

import SongRequestSubmissionForm from "./SongRequestSubmissionForm"

const panelClass = "mx-auto max-w-2xl px-[var(--page-inset)] pb-8 pt-5"

export default function SongRequestForm() {
  const { user, isLoading } = useUser()
  const isIframe = useIsIframeAuth()
  const signIn = () => handleAuthAction({ isIframe })

  if (user && !user.is_anonymous) {
    return <div className={panelClass}><SongRequestSubmissionForm key={user.id} /></div>
  }

  if (isLoading) return <p className={panelClass} role="status">Checking your account…</p>
  return (
    <div className={panelClass}>
      <p className="mb-4 text-neutral-300">Sign in to suggest a song.</p>
      <Button className="w-auto rounded-md px-4 py-2" onClick={signIn}>Sign in</Button>
    </div>
  )
}
