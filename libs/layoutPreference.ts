export const LAYOUT_COOKIE = "site-layout"
export const DEFAULT_LAYOUT = "16:9"

export type LayoutPreset = "4:3" | "16:9"

export function readLayoutPreset(value?: string): LayoutPreset {
  return value === "4:3" ? value : DEFAULT_LAYOUT
}
