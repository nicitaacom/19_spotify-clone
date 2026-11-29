import { createServerComponentClient } from "@/libs/supabaseServer"
import { isOwnerId } from "@/libs/getOwnerIds"
import { cache } from "react"

// OWNER_IDS_ARR is server-only, so a page that renders owner-only UI reads the session here and
// passes the answer down. useOwnerStore lands one render later (an effect in Sidebar) - fine for a
// button deep in the tree, wrong for a whole section, which would paint the non-owner copy first.
export const getIsOwner = cache(async (): Promise<boolean> => {
  const supabase = await createServerComponentClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  return !user?.is_anonymous && isOwnerId(user?.id)
})
