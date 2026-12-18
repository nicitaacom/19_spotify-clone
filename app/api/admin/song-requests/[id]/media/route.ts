import { NextResponse } from "next/server"

import { isId, requireCommerceUser } from "@/libs/commerceHttp"
import { songRequestError, songRequestJson } from "@/libs/songRequestHttp"
import { signSongRequestMedia } from "@/libs/songRequestMedia"
import { getSongRequest } from "@/libs/songRequests"

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user
  const { id } = await params
  if (!isId(id)) return songRequestJson({ error: "Suggestion not found." }, 404)

  try {
    const row = await getSongRequest(id)

    if (!row || (row.status !== "pending" && row.status !== "approved") || row.published_at) {
      return songRequestJson({ error: "These suggestion files are no longer available." }, 404)
    }

    const media = (await signSongRequestMedia([row])).get(row.id)
    if (!media) return songRequestJson({ error: "The submitted audio or cover could not be found." }, 404)
    return songRequestJson(media)
  } catch (error) {
    return songRequestError(error)
  }
}
