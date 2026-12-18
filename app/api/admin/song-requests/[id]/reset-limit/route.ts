import { NextResponse } from "next/server"

import { commerceAdmin } from "@/libs/commerceAdmin"
import { isId, requireCommerceUser } from "@/libs/commerceHttp"
import { songRequestError, songRequestJson } from "@/libs/songRequestHttp"
import { cleanupSongRequestMedia } from "@/libs/songRequestMedia"

const isTimestamp = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value))

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user
  const { id } = await params
  if (!isId(id)) return songRequestJson({ error: "Suggestion not found." }, 404)
  const body = await request.json().catch(() => null)

  if (!isTimestamp(body?.resetsAt) || (body.lastResetAt !== null && !isTimestamp(body.lastResetAt))) {
    return songRequestJson({ error: "Refresh the queue to check the current allowance." }, 400)
  }

  try {
    const { data: quota, error } = await commerceAdmin.rpc("reset_song_request_allowance", {
      p_id: id,
      p_admin_id: user.id,
      p_resets_at: body.resetsAt,
      p_last_reset_at: body.lastResetAt,
    }).single()
    if (error) throw error
    await cleanupSongRequestMedia()
    return songRequestJson({ quota })
  } catch (error) {
    return songRequestError(error)
  }
}
