"use client"

import { createContext, useContext, useState, type ReactNode } from "react"
import { LAYOUT_COOKIE, type LayoutPreset } from "@/libs/layoutPreference"

const LayoutPreference = createContext<{
  preset: LayoutPreset
  setPreset: (preset: LayoutPreset) => void
} | null>(null)

export function LayoutPreferenceProvider({ initialPreset, children }: { initialPreset: LayoutPreset; children: ReactNode }) {
  const [preset, setLayout] = useState(initialPreset)

  const setPreset = (next: LayoutPreset) => {
    setLayout(next)
    document.documentElement.dataset.layout = next
    document.cookie = `${LAYOUT_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`
  }

  return <LayoutPreference.Provider value={{ preset, setPreset }}>{children}</LayoutPreference.Provider>
}

export function useLayoutPreference() {
  const context = useContext(LayoutPreference)
  if (!context) throw new Error("Layout settings require LayoutPreferenceProvider.")
  return context
}
