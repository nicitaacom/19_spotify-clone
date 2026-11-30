import { getURL } from "@/app/utils/getURL"

export function getAuthCallbackUrl(provider: "github" | "google" | "credentials", returnTo?: string) {
  const params = new URLSearchParams({ provider })
  if (returnTo) params.set("next", returnTo)
  return getURL(`/auth/callback/oauth?${params}`)
}

export function clearAuthCallbackError() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has("auth_error")) return
  url.searchParams.delete("auth_error")
  window.history.replaceState(null, "", url)
}
