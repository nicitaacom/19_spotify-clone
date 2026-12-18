import { NextResponse } from "next/server"
import { privateNoStore, requireCommerceUser } from "@/libs/commerceHttp"
import { createSongDuplicateCheck } from "@/libs/songUploadRow"

export async function POST(request: Request) {
  const user = await requireCommerceUser(true)
  if (user instanceof NextResponse) return user

  const body = await request.json().catch(() => null)
  const title = typeof body?.title === "string" ? body.title.trim() : ""
  const author = typeof body?.author === "string" ? body.author.trim() : ""
  const size = body?.size
  const duration = body?.duration
  const validDuration = duration === undefined || (typeof duration === "number" && Number.isFinite(duration) && duration > 0)

  if (!title || !Number.isSafeInteger(size) || size <= 0 || !validDuration) {
    return NextResponse.json({ error: "Invalid song details." }, { status: 400, headers: privateNoStore })
  }

  try {
    const findSameSong = createSongDuplicateCheck(user.id, title, author, { size, duration }, null)
    const song = await findSameSong()
    return NextResponse.json({ song }, { headers: privateNoStore })
  } catch {
    return NextResponse.json({ error: "Could not check for a matching song." }, { status: 503, headers: privateNoStore })
  }
}
