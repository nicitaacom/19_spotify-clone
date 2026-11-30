import { createServerComponentClient } from "@/libs/supabaseServer"
import { isOwnerId } from "@/libs/getOwnerIds"
import { cache } from "react"

export const getSignedInUser = cache(async () => {
  const supabase = await createServerComponentClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  return user?.is_anonymous ? null : user
})

// Server-rendered owner controls use the verified account before the sidebar hydrates.
export const getIsOwner = cache(async (): Promise<boolean> => {
  const user = await getSignedInUser()
  return isOwnerId(user?.id)
})
