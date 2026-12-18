"use client"

import { useRouter } from "next/navigation"
import { useSyncExternalStore } from "react"

import { submitFormWithCredentialsFn } from "@/app/utils/submitFormWithCredentialsFn"
import { useAuthStore } from "@/components/auth/AuthStoreProvider"
import { readHttpError } from "@/libs/errorText"
import supabaseClient from "@/libs/supabaseClient"

import { InputEmail } from "./InputEmail"
import { InputPassword } from "./InputPassword"
import { SubmitFormButton } from "./SubmitFormButton"

const subscribeToHydration = () => () => {}

async function syncCurrentUser(provider: string) {
  const response = await fetch("/api/auth/sync-user", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider }),
  })
  if (!response.ok) return readHttpError(response, `Sync account after ${provider}`)
  return true as const
}

export function AuthCredentialsForm({ onAuthenticated, returnTo }: { onAuthenticated?: () => void; returnTo?: string }) {
  const router = useRouter()
  const store = useAuthStore()
  const { authMode, emailInputValue, passwordInputValue } = store
  const isHydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false)

  const submitCredentials = (event: React.FormEvent<HTMLFormElement>) => {
    return submitFormWithCredentialsFn(event, supabaseClient, {
      authMode,
      emailInputValue,
      passwordInputValue,
      returnTo,
    }, {
      setAuthMessage: store.setAuthMessage,
      setAuthStatus: store.setAuthStatus,
      setAuthMode: store.setAuthMode,
      setPasswordInputError: store.setPasswordInputError,
      setEmailInputError: store.setEmailInputError,
      setIsLoading: store.setIsLoading,
      onClose: onAuthenticated ?? store.resetAuthState,
      syncCurrentUserFn: syncCurrentUser,
      // The Turnstile gate is currently disabled for account authentication.
      ensureHumanVerifiedFn: async () => true,
      resetTurnstileFn: () => {},
      router,
    })
  }

  const openRecoveryForm = () => showMode("recover", "info")
  const returnToLogin = () => showMode("login", "error")

  function showMode(mode: "login" | "recover", status: "error" | "info") {
    store.setAuthMessage("")
    store.setAuthStatus(status)
    store.setPasswordInputValue("")
    store.setPasswordInputError("")
    store.setAuthMode(mode)
  }

  return (
    <form method="post" onSubmit={submitCredentials}>
      <fieldset className="min-w-0 space-y-3" disabled={!isHydrated}>
        <InputEmail />
        {authMode === "recover" ? (
          <p className="rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3 text-xs leading-5 text-white/60">
            We&apos;ll send a recovery email to this address.
          </p>
        ) : <InputPassword key={authMode} />}
        {authMode === "login" && (
          <button className="block px-1 text-xs text-white/60 transition hover:text-white" onClick={openRecoveryForm} type="button">
            Recover password
          </button>
        )}
        <SubmitFormButton />
        {authMode === "recover" && (
          <button className="block px-1 text-xs text-white/60 transition hover:text-white" onClick={returnToLogin} type="button">
            Back to login
          </button>
        )}
      </fieldset>
    </form>
  )
}
