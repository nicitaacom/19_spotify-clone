"use client"

import { useEffect } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import toast from "react-hot-toast"

import { clearAuthCallbackError } from "@/app/auth/authCallbackUrl"
import useAuthModal from "@/hooks/useAuthModal"
import { useUser } from "@/app/providers/UserProvider"
import { songSuggestionsLink } from "@/libs/songRequestLinks"

import AuthPanel from "./auth/AuthPanel"
import Modal from "./Modal"

export default function AuthModal() {
  const { session } = useUser()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { isOpen, onClose } = useAuthModal()
  const authError = pathname === songSuggestionsLink.href ? null : searchParams.get("auth_error")

  useEffect(() => {
    if (!session || session.user.is_anonymous) return
    router.refresh()
    onClose()
  }, [onClose, router, session])

  useEffect(() => {
    if (authError) toast.error(authError)
  }, [authError])

  const closeAuthModal = () => {
    if (authError) clearAuthCallbackError()
    onClose()
  }

  const changeAuthModal = (open: boolean) => {
    if (!open) closeAuthModal()
  }

  return (
    <Modal
      contentClassName="h-[calc(100%-32px)] max-h-[calc(100%-32px)] w-[calc(100%-32px)] border-0 bg-transparent p-0 rounded-[28px] overflow-y-auto overscroll-contain shadow-none drop-shadow-none md:h-auto md:max-h-[92vh] md:max-w-[960px]"
      isShowCloseButton={false}
      hideHeader
      isOpen={isOpen || Boolean(authError)}
      onChange={changeAuthModal}
      title="Account authentication"
      description="Log in with email, GitHub, or Google.">
      <AuthPanel key={authError ?? "account"} initialError={authError ?? undefined} onClose={closeAuthModal} />
    </Modal>
  )
}
