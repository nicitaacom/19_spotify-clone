import "server-only"

import { NextResponse } from "next/server"

import { privateNoStore, requireCommerceUser } from "@/libs/commerceHttp"
import { errorText } from "@/libs/errorText"
import { isOwnerId } from "@/libs/getOwnerIds"

export function songRequestJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: privateNoStore })
}

function isSongRequestSchemaMissing(error: unknown) {
  const code = (error as { code?: string } | null)?.code
  return code === "PGRST202" || code === "PGRST205" || code === "42P01" || code === "42883"
}

export function songRequestUnavailableMessage(error: unknown) {
  return isSongRequestSchemaMissing(error)
    ? "Song suggestions will be available after the database update."
    : "Song suggestions are temporarily unavailable. Try again."
}

export function songRequestError(error: unknown) {
  const failure = error as { code?: string; message?: string } | null

  if (failure?.code === "PT404" || failure?.code === "PT409") {
    return songRequestJson({ error: failure.message }, Number(failure.code.slice(2)))
  }

  console.error("Song request operation failed", errorText(error))
  return songRequestJson({ error: songRequestUnavailableMessage(error) }, isSongRequestSchemaMissing(error) ? 503 : 500)
}

export async function requireSongRequester() {
  const user = await requireCommerceUser()
  if (user instanceof NextResponse) return user
  if (isOwnerId(user.id)) return songRequestJson({ error: "Site admins can upload songs from My Songs." }, 403)
  return user
}
