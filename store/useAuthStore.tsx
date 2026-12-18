"use client"

import { createContext, useContext } from "react"
import { useStore } from "zustand"
import useAuth from "./useAuth"

export const AuthStoreContext = createContext<ReturnType<typeof useAuth> | null>(null)

export function useAuthStore() {
  const store = useContext(AuthStoreContext)
  if (!store) throw new Error("Auth forms must be rendered within AuthStoreProvider.")
  return useStore(store)
}
