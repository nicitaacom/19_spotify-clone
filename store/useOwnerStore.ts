"use client"

import { createContext, createElement, useContext, type ReactNode } from "react"

const OwnerContext = createContext<boolean | null>(null)

export function OwnerProvider({ isOwner, children }: { isOwner: boolean; children: ReactNode }) {
  return createElement(OwnerContext.Provider, { value: isOwner }, children)
}

function useOwnerStore() {
  const isOwner = useContext(OwnerContext)
  if (isOwner === null) throw new Error("OwnerProvider is missing from the app layout.")
  return { isOwner }
}

export default useOwnerStore
