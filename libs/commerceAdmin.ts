import "server-only"
import { createClient } from "@supabase/supabase-js"
import type { Database } from "@/app/interfaces/types_db"

import { supabaseFetch } from "./supabaseFetch"
import { lazyServerClient } from "./lazyServerClient"

// Keep catalog/access reads independent of Stripe configuration.
export const commerceAdmin = lazyServerClient(() => createClient<Database>(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "",
  process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: supabaseFetch } }
))
