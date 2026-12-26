import { useEffect } from "react"

import usePlayer from "@/store/usePlayer"

// `Space` and `F10` play or pause the file opened on a tool page.
export function useSpacebarPlayback(enabled: boolean, toggle: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space" && event.key !== " " && event.code !== "F10") return
      const element = document.activeElement as HTMLElement | null
      const tag = element?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA" || element?.isContentEditable) return
      if (!enabled) return
      // a song playing in the player bar gets the key, so it pauses
      const { isPlaying: isPlayerBarPlaying } = usePlayer.getState()
      if (isPlayerBarPlaying) return
      event.preventDefault()
      // else the player bar (`components/Player.tsx`) must not start its own song on the same key
      event.stopImmediatePropagation()
      element?.blur()
      toggle()
    }

    // capture: before the player bar's listener
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [enabled, toggle])
}
