import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"

import supabaseClient from "@/libs/supabaseClient"

export function useCurrentPlaylist(isEnabled: boolean, userId: string | undefined) {
  const pathname = usePathname()
  const routeSlug = pathname?.match(/^\/playlists\/([^/]+)\/?$/)?.[1]
  const [result, setResult] = useState<{ key: string; playlist: { id: string; slug: string; title: string } | null } | null>(null)
  const key = `${userId ?? ""}:${routeSlug ?? ""}`

  useEffect(() => {
    let ignore = false
    if (!isEnabled || !userId || !routeSlug) return
    void supabaseClient.from("19_playlists").select("id, slug, title")
      .eq("user_id", userId).eq("slug", decodeURIComponent(routeSlug)).maybeSingle()
      .then(({ data, error }) => {
        if (!ignore) setResult({ key, playlist: !error && data ? { ...data, id: String(data.id) } : null })
      })
    return () => { ignore = true }
  }, [isEnabled, userId, routeSlug, key])

  return isEnabled && result?.key === key ? result.playlist : null
}
