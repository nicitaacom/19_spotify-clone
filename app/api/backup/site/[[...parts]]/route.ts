import { NextResponse } from "next/server"
import { privateNoStore, requireCommerceUser } from "@/libs/commerceHttp"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const jobId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/
const chunkLimit = 8 * 1024 * 1024
const responseHeaders = ["content-type", "content-length", "content-disposition", "content-range", "accept-ranges"]

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: privateNoStore })
}

async function handle(request: Request, { params }: { params: Promise<{ parts?: string[] }> }) {
  const { parts = [] } = await params
  const [id, action] = parts
  const method = request.method
  const isJob = Boolean(id && jobId.test(id))
  const starting = parts.length === 0 && method === "POST"
  const status = parts.length === 1 && isJob && method === "GET"
  const cancel = parts.length === 1 && isJob && method === "DELETE"
  const sending = parts.length === 2 && isJob && action === "upload" && method === "PUT"
  const activate = parts.length === 2 && isJob && action === "activate" && method === "POST"
  const download = parts.length === 2 && isJob && action === "download" && method === "GET"
  if (!starting && !status && !cancel && !sending && !activate && !download) return error("Backup action not found.", 404)

  const headers = new Headers()
  const statusToken = status ? request.headers.get("x-backup-status-token") : null
  if (statusToken && /^[\w-]{43}$/.test(statusToken)) {
    headers.set("x-backup-status-token", statusToken)
  } else {
    if (method !== "GET") {
      const origin = request.headers.get("origin")
      const host = request.headers.get("host")
      const crossSite = request.headers.get("sec-fetch-site") === "cross-site"
      const publicOrigin = process.env.NEXT_PUBLIC_PRODUCTION_URL?.replace(/\/+$/, "")
      const sameOrigin = origin === publicOrigin || origin === `https://${host}` || origin === `http://${host}`
      if (!host || !sameOrigin || crossSite) {
        return error("Open backup and restore from this site.", 403)
      }
    }
    const user = await requireCommerceUser(true)
    if (user instanceof NextResponse) return user
    headers.set("x-backup-owner", user.id)
  }

  const endpoint = process.env.SITE_BACKUP_WORKER_URL
  const token = process.env.SITE_BACKUP_WORKER_TOKEN
  if (!endpoint || !token) return error("Full-site backup is unavailable until the server is configured.", 503)
  headers.set("Authorization", `Bearer ${token}`)

  let body: BodyInit | undefined
  if (starting) {
    const input = (await request.json().catch(() => null)) as { kind?: string; size?: number } | null
    if (input?.kind !== "export" && !(input?.kind === "import" && Number.isSafeInteger(input.size) && Number(input.size) > 0)) {
      return error("Choose backup or select a full-site archive.", 400)
    }
    body = JSON.stringify({ kind: input.kind, size: input.size })
    headers.set("Content-Type", "application/json")
  }
  if (sending) {
    const offset = request.headers.get("x-backup-offset") ?? ""
    const length = request.headers.get("x-backup-length") ?? ""
    const actualLength = request.headers.get("content-length")
    const bytes = Number(length)
    const position = Number(offset)
    const requestBytes = Number(actualLength)
    const validOffset = /^\d+$/.test(offset) && Number.isSafeInteger(position)
    const lengthMatches = actualLength === null || requestBytes === bytes
    if (!validOffset || !/^\d+$/.test(length) || bytes < 1 || bytes > chunkLimit || !lengthMatches || !request.body) {
      return error("Invalid backup chunk.", 400)
    }
    headers.set("x-backup-offset", offset)
    headers.set("x-backup-length", length)
    body = request.body
  }
  const confirmed = request.headers.get("x-backup-confirm") === "replace"
  if (activate && confirmed) headers.set("x-backup-confirm", "replace")
  const range = download ? request.headers.get("range") : null
  if (range) headers.set("Range", range)

  const path = `/jobs${parts.length ? `/${parts.join("/")}` : ""}`
  try {
    const init: RequestInit & { duplex?: "half" } = { method, headers, body, cache: "no-store", redirect: "error", signal: request.signal }
    if (sending) init.duplex = "half"
    const response = await fetch(new URL(path, endpoint), init)
    const forwarded = new Headers(privateNoStore)
    forwarded.set("X-Content-Type-Options", "nosniff")
    for (const header of responseHeaders) {
      const value = response.headers.get(header)
      if (value) forwarded.set(header, value)
    }
    return new Response(response.body, { status: response.status, headers: forwarded })
  } catch {
    return error("The full-site backup service is temporarily unavailable.", 503)
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE }
