import { createMiddlewareClient } from "@supabase/auth-helpers-nextjs"
import { NextRequest, NextResponse } from "next/server"

import { supabaseClientOptions } from "@/libs/supabaseFetch"

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname
  if (pathname === "/api/backup/site" || pathname.startsWith("/api/backup/site/")) return NextResponse.next()
  const worker = process.env.SITE_BACKUP_WORKER_URL
  const token = process.env.SITE_BACKUP_WORKER_TOKEN

  if (worker && token && !pathname.startsWith("/_next/")) {
    try {
      const response = await fetch(new URL("/maintenance", worker), {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(1000), redirect: "error",
      })

      if (response.ok && (await response.json()).active === true) {
        return new NextResponse("The music site is in maintenance for a backup or restore. Please try again shortly.", {
          status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "Retry-After": "60" },
        })
      }
    } catch {
      // The site can serve normal requests while its backup worker is unavailable.
    }
  }

  const requestHeaders = new Headers(req.headers)
  requestHeaders.set("x-pathname", pathname)
  const res = NextResponse.next({ request: { headers: requestHeaders } })
  const supabase = createMiddlewareClient(
    { req, res },
    { supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, options: supabaseClientOptions },
  )
  await supabase.auth.getSession()
  // /embed: anyone may frame it. Every other page: this site itself + outreach-tool's music panel
  // (it holds the full site in an iframe with ?playOnPhone=1 - hooks/usePlayOnPhone.ts)
  res.headers.set(
    "Content-Security-Policy",
    req.nextUrl.pathname === "/embed"
      ? "frame-ancestors * file:"
      : "frame-ancestors 'self' https://outreach-tool.com https://www.outreach-tool.com http://localhost:3000",
  )

  return res
}
