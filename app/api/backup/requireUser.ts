import { NextResponse } from "next/server"
import { createRouteHandlerClient } from "@/libs/supabaseServer"

export async function requireUser(request?: Request) {
  const supabase = await createRouteHandlerClient()
  const authorization = request?.headers.get("authorization")
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  const {
    data: { user },
  } = await supabase.auth.getUser(token)

  if (!user || user.is_anonymous) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 }) as NextResponse
  }

  return { userId: user.id, email: user.email, supabase }
}
