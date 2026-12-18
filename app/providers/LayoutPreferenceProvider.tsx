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

const layouts = [
  {
    value: "4:3",
    label: "Stretched",
    preview: "w-1/3"
  },
  {
    value: "16:9",
    label: "Standard",
    preview: "w-1/4"
  },
] as const satisfies readonly { value: LayoutPreset; label: string; preview: string }[]

export function LayoutPresetOptions() {
  const context = useContext(LayoutPreference)
  if (!context) throw new Error("Layout settings require LayoutPreferenceProvider.")
  const { preset, setPreset } = context

  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3" role="group" aria-label="Layout preset">
      {layouts.map(({ value, label, preview }) => {
        const selected = preset === value
        return (
          <button
            className={`flex min-w-0 flex-col items-start gap-2.5 rounded-lg border p-3 text-left transition-colors focus-visible:outline-neon ${
              selected ? "border-neon/60 bg-neon/10 text-neon" : "border-white/10 bg-surface text-neutral-400 hover:border-white/25 hover:text-white"
            }`}
            key={value}
            type="button"
            aria-pressed={selected}
            onClick={() => setPreset(value)}>
            <span className="flex aspect-video w-[3.125rem] rounded border border-current p-1" aria-hidden="true">
              <span className={`${preview} border-r border-current opacity-60`} />
              <span className="ml-1 flex-1 rounded-sm bg-current opacity-25" />
            </span>
            <span className="text-sm font-semibold">{value} <span className="font-normal text-neutral-300">{label}</span></span>
          </button>
        )
      })}
    </div>
  )
}
