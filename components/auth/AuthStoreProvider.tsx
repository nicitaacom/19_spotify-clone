"use client"

import { createContext, useContext, useState, type ReactNode } from "react"
import { useStore } from "zustand"
import { createAuthStore } from "@/store/useAuth"

const AuthStoreContext = createContext<ReturnType<typeof createAuthStore> | null>(null)

export function useAuthStore() {
  const store = useContext(AuthStoreContext)
  if (!store) throw new Error("Auth forms must be rendered within AuthStoreProvider.")
  return useStore(store)
}

export default function AuthStoreProvider({ children, initialError = "" }: { children: ReactNode; initialError?: string }) {
  const [store] = useState(() => createAuthStore(initialError))
  return <AuthStoreContext.Provider value={store}>{children}</AuthStoreContext.Provider>
}
