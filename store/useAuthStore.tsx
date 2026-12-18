"use client"

import { createContext, useContext, useState, type ReactNode } from "react"
import { createStore, useStore } from "zustand"

type AuthMode = "login" | "register" | "recover"
type AuthStatus = "error" | "info" | "success"

interface AuthStore {
  emailInputValue: string
  setEmailInputValue: (value: string) => void

  emailInputError: string
  setEmailInputError: (error: string) => void

  passwordInputValue: string
  setPasswordInputValue: (value: string) => void

  passwordInputError: string
  setPasswordInputError: (error: string) => void

  authMode: AuthMode
  setAuthMode: (mode: AuthMode) => void

  authMessage: string
  setAuthMessage: (message: string) => void

  authStatus: AuthStatus
  setAuthStatus: (status: AuthStatus) => void

  isLoading: boolean
  setIsLoading: (loading: boolean) => void

  resetAuthState: () => void
}

const createAuthStore = (initialError: string) => createStore<AuthStore>(set => ({
  emailInputValue: "",
  setEmailInputValue: emailInputValue => set({ emailInputValue }),

  emailInputError: "",
  setEmailInputError: emailInputError => set({ emailInputError }),

  passwordInputValue: "",
  setPasswordInputValue: passwordInputValue => set({ passwordInputValue }),

  passwordInputError: "",
  setPasswordInputError: passwordInputError => set({ passwordInputError }),

  authMode: "login",
  setAuthMode: authMode => set({ authMode }),

  authMessage: initialError,
  setAuthMessage: authMessage => set({ authMessage }),

  authStatus: "error",
  setAuthStatus: authStatus => set({ authStatus }),

  isLoading: false,
  setIsLoading: isLoading => set({ isLoading }),

  resetAuthState: () =>
    set({
      authMode: "login",
      authMessage: "",
      authStatus: "error",
      emailInputValue: "",
      emailInputError: "",
      passwordInputValue: "",
      passwordInputError: "",
      isLoading: false,
    }),
}))

const AuthStoreContext = createContext<ReturnType<typeof createAuthStore> | null>(null)

export function AuthStoreProvider({ children, initialError = "" }: { children: ReactNode; initialError?: string }) {
  const [store] = useState(() => createAuthStore(initialError))
  return <AuthStoreContext.Provider value={store}>{children}</AuthStoreContext.Provider>
}

export function useAuthStore() {
  const store = useContext(AuthStoreContext)
  if (!store) throw new Error("Auth forms must be rendered within AuthStoreProvider.")
  return useStore(store)
}
