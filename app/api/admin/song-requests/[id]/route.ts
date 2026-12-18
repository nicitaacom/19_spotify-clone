import { NextResponse } from "next/server"

import { commerceAdmin } from "@/libs/commerceAdmin"
import { isId, requireCommerceUser } from "@/libs/commerceHttp"
import { songRequestError, songRequestJson } from "@/libs/songRequestHttp"
import { cleanupSongRequestMedia, purgeRejectedSongRequest } from "@/libs/songRequestMedia"
import { getSongRequest, getSongRequestQuota } from "@/libs/songRequests"

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user
  const { id } = await params
  if (!isId(id)) return songRequestJson({ error: "Suggestion not found." }, 404)

  try {
    const row = await getSongRequest(id)
    if (!row?.submitted_at) return songRequestJson({ error: "Suggestion not found." }, 404)
    const quota = row.user_id ? await getSongRequestQuota(row.user_id) : null
    return songRequestJson({ status: row.status, quota })
  } catch (error) {
    return songRequestError(error)
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user
  const { id } = await params
  if (!isId(id)) return songRequestJson({ error: "Suggestion not found." }, 404)
  const body = await request.json().catch(() => null)

  if (body?.action !== "approve" && body?.action !== "reject") {
    return songRequestJson({ error: "Choose approve or reject." }, 400)
  }

  try {
    const approve = body.action === "approve"
    const { data, error } = await commerceAdmin.rpc("review_song_request", {
      p_id: id, p_reviewer: user.id, p_approve: approve,
    }).single()
    if (error) throw error
    const quota = data.user_id ? { ...data, user_id: data.user_id } : null
    if (!approve) await purgeRejectedSongRequest(id)
    await cleanupSongRequestMedia()
    return songRequestJson({ status: approve ? "approved" : "rejected", quota })
  } catch (error) {
    return songRequestError(error)
  }
}
