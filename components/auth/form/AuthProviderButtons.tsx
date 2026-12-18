"use client"

import toast from "react-hot-toast"
import { FaGithub } from "react-icons/fa"
import { FcGoogle } from "react-icons/fc"

import { getAuthCallbackUrl } from "@/app/auth/authCallbackUrl"
import Button from "@/components/Button"
import { useAuthStore } from "@/components/auth/AuthStoreProvider"
import { errorText } from "@/libs/errorText"
import supabaseClient from "@/libs/supabaseClient"

const providers = [
  {
    id: "github",
    label: "GitHub",
    Icon: FaGithub
  },
  {
    id: "google",
    label: "Google",
    Icon: FcGoogle
  },
] as const

function useProviderSignIn(returnTo?: string) {
  const { isLoading, setAuthMessage, setAuthStatus, setIsLoading } = useAuthStore()

  const signInWithProvider = async (provider: "github" | "google") => {
    setAuthMessage("")
    setAuthStatus("error")
    setIsLoading(true)

    try {
      const { error } = await supabaseClient.auth.signInWithOAuth({
        provider,
        options: { redirectTo: getAuthCallbackUrl(provider, returnTo) },
      })
      if (error) throw error
    } catch (error) {
      const message = errorText(error)
      setAuthMessage(message)
      toast.error(message)
      setIsLoading(false)
    }
  }

  return { isLoading, signInWithProvider }
}

export function AuthProviderButtons({ returnTo }: { returnTo?: string }) {
  const { isLoading, signInWithProvider } = useProviderSignIn(returnTo)

  return (
    <>
      <div className="flex items-center gap-3 py-1">
        <div className="h-px flex-1 bg-white/10" />
        <span className="text-xs uppercase tracking-[0.2em] text-white/50">or</span>
        <div className="h-px flex-1 bg-white/10" />
      </div>
      {providers.map(({ id, label, Icon }) => (
        <Button
          key={id}
          className="rounded-2xl border border-white/10 bg-white px-4 py-3 text-sm font-semibold text-black"
          disabled={isLoading}
          onClick={() => signInWithProvider(id)}>
          <span className="flex items-center justify-center gap-3">
            <Icon size={18} aria-hidden="true" />
            <span>Continue with {label}</span>
          </span>
        </Button>
      ))}
    </>
  )
}
