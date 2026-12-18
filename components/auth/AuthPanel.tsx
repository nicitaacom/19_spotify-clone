"use client"

import { useEffect, useState, type ReactNode } from "react"
import { IoMdClose } from "react-icons/io"
import { MdOutlineErrorOutline } from "react-icons/md"

import { clearAuthCallbackError } from "@/app/auth/authCallbackUrl"
import { AuthStoreContext, useAuthStore } from "@/hooks/useAuthStore"
import { createAuthStore } from "@/store/useAuth"

import styles from "./AuthPanel.module.css"
import { AuthVisualPanel } from "./AuthVisualPanel"
import { OrganicCanvasBackground } from "./OrganicCanvasBackground"
import { AuthCredentialsForm } from "./form/AuthCredentialsForm"
import { AuthModeButton } from "./form/AuthModeButton"
import { AuthProviderButtons } from "./form/AuthProviderButtons"

const headings = {
  login: "Log in to your account",
  register: "Create your account",
  recover: "Recover your password",
}

const statusStyles = {
  error: "border-rose-400/20 bg-rose-400/10 text-rose-100",
  info: "border-sky-400/20 bg-sky-400/10 text-sky-100",
  success: "border-neon/20 bg-neon/10 text-neon/90",
}

function AuthStoreProvider({ children, initialError = "" }: { children: ReactNode; initialError?: string }) {
  const [store] = useState(() => createAuthStore(initialError))
  return <AuthStoreContext.Provider value={store}>{children}</AuthStoreContext.Provider>
}

function AuthForm({ onAuthenticated, returnTo }: { onAuthenticated?: () => void; returnTo?: string }) {
  const { authMode, authMessage, authStatus } = useAuthStore()
  return (
    <div className="space-y-6 rounded-[24px] border border-white/10 bg-black/25 p-5 shadow-[0_30px_80px_rgba(0,0,0,0.28)] backdrop-blur-xl md:p-7">
      <h2 className="text-2xl font-semibold leading-tight text-white">{headings[authMode]}</h2>
      <AuthModeButton />
      {authMessage && (
        <div className={`flex items-start gap-3 rounded-2xl border p-4 text-sm ${statusStyles[authStatus]}`} role={authStatus === "error" ? "alert" : "status"}>
          <MdOutlineErrorOutline aria-hidden="true" className="mt-0.5 shrink-0" size={18} />
          <p className="leading-6">{authMessage}</p>
        </div>
      )}
      <div className="space-y-3">
        <AuthCredentialsForm onAuthenticated={onAuthenticated} returnTo={returnTo} />
        {authMode !== "recover" && <AuthProviderButtons returnTo={returnTo} />}
      </div>
    </div>
  )
}

export default function AuthPanel({ onClose, returnTo, initialError }: { onClose?: () => void; returnTo?: string; initialError?: string }) {
  const inline = onClose === undefined

  useEffect(() => {
    if (inline && initialError) clearAuthCallbackError()
  }, [initialError, inline])

  return (
    <OrganicCanvasBackground className={`${styles.panel} h-full`}>
      {onClose && (
        <button
          aria-label="Close"
          className="absolute right-3 top-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full text-white/50 transition hover:bg-white/10 hover:text-white focus:outline-none"
          onClick={onClose}
          type="button">
          <IoMdClose size={18} />
        </button>
      )}
      <div className={styles.layout} data-inline={inline ? "" : undefined}>
        <AuthVisualPanel className={styles.visual} />
        <div className="relative flex min-w-0 flex-col justify-center p-4 sm:p-5 md:p-7">
          <AuthStoreProvider initialError={initialError}>
            <AuthForm onAuthenticated={onClose} returnTo={returnTo} />
          </AuthStoreProvider>
        </div>
      </div>
    </OrganicCanvasBackground>
  )
}
