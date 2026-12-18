import { NextResponse } from "next/server"

import { commerceAdmin } from "@/libs/commerceAdmin"
import { isId } from "@/libs/commerceHttp"
import { requireSongRequester, songRequestError, songRequestJson } from "@/libs/songRequestHttp"
import { cleanupSongRequestMedia } from "@/libs/songRequestMedia"
import { getSongRequest, getSongRequestQuota, songRequestLimitResponse } from "@/libs/songRequests"

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(_request: Request, { params }: RouteContext) {
  const user = await requireSongRequester()
  if (user instanceof NextResponse) return user
  const { id } = await params
  if (!isId(id)) return songRequestJson({ error: "Suggestion not found." }, 404)

  try {
    const { data, error } = await commerceAdmin.rpc("submit_song_request", { p_user_id: user.id, p_id: id })
    if (error) throw error
    if (data === "missing") return songRequestJson({ error: "Suggestion not found." }, 404)
    if (data === "expired") return songRequestJson({ error: "This draft expired. Start a new suggestion." }, 409)

    if (data === "missing_media") {
      return songRequestJson({ error: "Both an audio file and a cover are required. Upload the missing files or discard the draft to select new ones." }, 422)
    }

    if (data === "limit") return await songRequestLimitResponse(user.id)

    const [quota] = await Promise.all([getSongRequestQuota(user.id), cleanupSongRequestMedia()])
    return songRequestJson({ quota })
  } catch (error) {
    return songRequestError(error)
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const user = await requireSongRequester()
  if (user instanceof NextResponse) return user
  const { id } = await params
  if (!isId(id)) return songRequestJson({ error: "Draft not found." }, 404)

  try {
    const { data, error } = await commerceAdmin.from("19_song_requests").update({ status: "discarded" })
      .eq("id", id).eq("user_id", user.id).eq("status", "draft").select("id").maybeSingle()
    if (error) throw error

    if (!data) {
      const row = await getSongRequest(id)
      if (row?.user_id !== user.id || row.status !== "discarded") return songRequestJson({ error: "Draft not found." }, 404)
    }

    await cleanupSongRequestMedia(id)
    return songRequestJson({ quota: await getSongRequestQuota(user.id) })
  } catch (error) {
    return songRequestError(error)
  }
}
