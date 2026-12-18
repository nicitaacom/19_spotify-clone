"use client"

import { createContext, useContext } from "react"
import { useStore } from "zustand"
import type { createAuthStore } from "./useAuth"

export const AuthStoreContext = createContext<ReturnType<typeof createAuthStore> | null>(null)

export function useAuthStore() {
  const store = useContext(AuthStoreContext)
  if (!store) throw new Error("Auth forms must be rendered within AuthStoreProvider.")
  return useStore(store)
}
