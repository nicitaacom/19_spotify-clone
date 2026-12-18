import { NextResponse } from "next/server"
import { errorText } from "@/libs/errorText"

import { createRouteHandlerClient } from "@/libs/supabaseServer"
import { songSuggestionsLink } from "@/libs/songRequestLinks"
import { upsertSpotifyUserFn } from "../functions/upsertSpotifyUserFn"

// The origin the browser sees, not the one the server listens on. Inside the VPS image (Coolify + Traefik,
// Next standalone) request.url is built from the container's own HOSTNAME + PORT - https://0.0.0.0:3019 -
// so a redirect made from url.origin sent the browser to 0.0.0.0 after every login (2026-11-02). The proxy
// forwards the public host + scheme in x-forwarded-host / x-forwarded-proto; Next fills x-forwarded-host
// from the Host header itself when no proxy set it, so `next dev` on any port lands here as well.
const publicOrigin = (request: Request, url: URL) => {
  const forwardedHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  const host = forwardedHost?.split(",")[0].trim()
  if (!host) return url.origin
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? url.protocol.replace(":", "")
  return `${protocol}://${host}`
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const origin = publicOrigin(request, url)
  const code = url.searchParams.get("code")
  const provider = url.searchParams.get("provider") ?? "github"
  const providerError = url.searchParams.get("error_description") ?? url.searchParams.get("error")
  const requestedPath = url.searchParams.get("next")
  const returnTo = requestedPath === songSuggestionsLink.href ? songSuggestionsLink.href : "/"

  const redirectToSite = (authError?: string) => {
    const destination = new URL(returnTo, origin)
    if (authError) destination.searchParams.set("auth_error", authError)
    return NextResponse.redirect(destination)
  }

  if (providerError) return redirectToSite(providerError)
  if (!code) return redirectToSite("Missing OAuth code.")

  try {
    const supabase = await createRouteHandlerClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.exchangeCodeForSession(code)

    if (error) return redirectToSite(errorText(error))
    if (!user) return redirectToSite("OAuth code exchange returned no user.")

    const upsertUserResp = await upsertSpotifyUserFn(user, provider)
    return redirectToSite(typeof upsertUserResp === "string" ? upsertUserResp : undefined)
  } catch (error) {
    return redirectToSite(errorText(error))
  }
}
