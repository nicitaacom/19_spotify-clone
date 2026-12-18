import { NextResponse } from "next/server"
import { commerceAdmin as admin } from "@/libs/commerceAdmin"
import { commerceError, isId, requireCommerceUser } from "@/libs/commerceHttp"
import { isOwnerId } from "@/libs/getOwnerIds"

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireCommerceUser()
  if (user instanceof NextResponse) return user

  try {
    const { id } = await params
    if (!isId(id)) return NextResponse.json({ error: "Invalid playlist." }, { status: 400 })

    const isAdmin = isOwnerId(user.id)
    const deletion = admin.from("19_playlists").delete().eq("id", id)
    const authorizedDeletion = isAdmin ? deletion : deletion.eq("user_id", user.id)
    const { data: removed, error } = await authorizedDeletion.select("id").maybeSingle()

    if (error?.code === "23503" && error.message.includes("19_playlist_orders")) {
      return NextResponse.json(
        { error: "This playlist has order history. Unlist it to hide it from the public playlists." },
        { status: 409 },
      )
    }

    if (error) throw error
    if (!removed) return NextResponse.json({ error: "Playlist not found." }, { status: 404 })
    return NextResponse.json({ success: true })
  } catch (error) {
    return commerceError(error, 503)
  }
}
