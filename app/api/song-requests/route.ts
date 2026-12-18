import { NextResponse } from "next/server"

import { commerceAdmin } from "@/libs/commerceAdmin"
import { isId } from "@/libs/commerceHttp"
import { requireSongRequester, songRequestError, songRequestJson } from "@/libs/songRequestHttp"
import { parseSongRequestInput } from "@/libs/songRequestInput"
import { cleanupSongRequestMedia } from "@/libs/songRequestMedia"
import { getSongRequestQuota, getSongRequestState, songRequestLimitResponse } from "@/libs/songRequests"

export async function GET() {
  const user = await requireSongRequester()
  if (user instanceof NextResponse) return user

  try {
    return songRequestJson(await getSongRequestState(user.id))
  } catch (error) {
    return songRequestError(error)
  }
}

export async function POST(request: Request) {
  const user = await requireSongRequester()
  if (user instanceof NextResponse) return user
  const body = await request.json().catch(() => null)
  if (!isId(body?.id)) return songRequestJson({ error: "Start the suggestion form again." }, 400)

  let input: ReturnType<typeof parseSongRequestInput>

  try {
    input = parseSongRequestInput(body)
  } catch (error) {
    return songRequestJson({ error: (error as Error).message }, 400)
  }

  try {
    const { data, error } = await commerceAdmin.rpc("begin_song_request", {
      p_user_id: user.id,
      p_id: body.id,
      p_title: input.title,
      p_author: input.author,
      p_audio_url: input.audioUrl,
      p_audio_extension: input.audioExtension,
      p_cover_extension: input.coverExtension,
    })
    if (error) throw error
    await cleanupSongRequestMedia()
    if (data === "limit") return await songRequestLimitResponse(user.id)
    if (data === "expired") return songRequestJson({ error: "This draft expired. Start a new suggestion." }, 409)
    if (data === "draft_exists") return songRequestJson({ error: "You already have a draft. Finish or discard it first." }, 409)

    if (data === "submitted") {
      return songRequestJson({ quota: await getSongRequestQuota(user.id), draft: null, submitted: true })
    }

    const state = await getSongRequestState(user.id)

    if (state.draft?.id !== body.id.toLowerCase()) {
      return songRequestJson({ error: "This draft was closed. Refresh the form to continue." }, 409)
    }

    return songRequestJson({ ...state, submitted: false })
  } catch (error) {
    return songRequestError(error)
  }
}
