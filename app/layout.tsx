import "./globals.css"

import { cookies, headers } from "next/headers"
import Script from "next/script"

import Sidebar from "../components/Sidebar"
import UserProvider from "./providers/UserProvider"
import ModalProvider from "./providers/ModalProvider"
import ToasterProvider from "./providers/ToastProvider"
import getSongsByUserId from "@/actions/getSongsByUserId"
import Player from "@/components/Player"
import { getIsOwner } from "@/libs/getIsOwner"
import { PlaybackSyncProvider } from "./providers/PlaybackSyncProvider"
import OfflineProvider from "./providers/OfflineProvider"
import IframeFocusProvider from "./providers/IframeFocusProvider"
import { UTMTracker } from "./features/UTM/UTMTracker"
import { LayoutPreferenceProvider } from "./providers/LayoutPreferenceProvider"
import { LAYOUT_COOKIE, readLayoutPreset } from "@/libs/layoutPreference"
import { OwnerProvider } from "@/app/providers/OwnerProvider"

export const metadata = {
  title: "Spotify clone",
  description: "Listen to music!",
  icons: {
    icon: "/favicon.png",
  },
  // Dark Reader rewrites svg stroke/fill into --darkreader-inline-* before hydration.
  // This tag makes that extension remove those edits. The site is already dark.
  other: {
    "darkreader-lock": "true",
  },
}

export const revalidate = 0

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const pathname = (await headers()).get("x-pathname") ?? ""

  if (pathname === "/embed") {
    return (
      <html lang="en" data-embed="" suppressHydrationWarning>
        <body suppressHydrationWarning>{children}</body>
      </html>
    )
  }

  const [userSongs, isOwner, cookieStore] = await Promise.all([getSongsByUserId(), getIsOwner(), cookies()])
  const preset = readLayoutPreset(cookieStore.get(LAYOUT_COOKIE)?.value)

  // Dark Reader sets data-darkreader-* on html/body before hydration.
  return (
    <html lang="en" data-layout={preset} suppressHydrationWarning>
      <body suppressHydrationWarning>
        {process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ? (
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
            strategy="afterInteractive"
          />
        ) : null}
        <ToasterProvider />
        <OfflineProvider />
        <IframeFocusProvider />
        <UTMTracker />
        <OwnerProvider isOwner={isOwner}>
        <UserProvider>
          <PlaybackSyncProvider>
            <ModalProvider isOwner={isOwner} />
            <LayoutPreferenceProvider initialPreset={preset}>
              <Sidebar songs={userSongs} isOwner={isOwner}>
                {children}
              </Sidebar>
            </LayoutPreferenceProvider>
            <Player />
          </PlaybackSyncProvider>
        </UserProvider>
        </OwnerProvider>
      </body>
    </html>
  )
}
