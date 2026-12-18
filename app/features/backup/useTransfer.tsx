"use client"

import { useEffect } from "react"
import { useWarnBeforeUnload } from "@/hooks/useWarnBeforeUnload"
import useDbBackupModal from "./useDbBackupModal"

export const transferWarning = "Keep this tab open and stay on this page until the transfer finishes."

export async function runTransfer<T>(run: () => Promise<T>) {
  const transferStore = useDbBackupModal.getState()
  const { transferActive } = transferStore
  if (transferActive) return
  transferStore.setTransferActive(true)

  try {
    return await run()
  } finally {
    useDbBackupModal.getState().setTransferActive(false)
  }
}

type NavigationEvent = Event & { destination: { url: string }; downloadRequest?: string | null }

export function TransferGuard() {
  const { transferActive: active } = useDbBackupModal()
  useWarnBeforeUnload(active)

  useEffect(() => {
    if (!active) return
    const navigation = (window as Window & { navigation?: EventTarget }).navigation

    const isRouteChange = (href: string) => {
      const url = new URL(href, location.href)
      return url.origin === location.origin && (url.pathname !== location.pathname || url.search !== location.search)
    }

    const onNavigate = (event: Event) => {
      const { destination, downloadRequest } = event as NavigationEvent
      if (event.cancelable && downloadRequest == null && isRouteChange(destination.url)) event.preventDefault()
    }

    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null

      if (link instanceof HTMLAnchorElement && (!link.target || link.target === "_self") && !link.hasAttribute("download") && isRouteChange(link.href)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }

    navigation?.addEventListener("navigate", onNavigate)
    document.addEventListener("click", onClick, true)
    return () => {
      navigation?.removeEventListener("navigate", onNavigate)
      document.removeEventListener("click", onClick, true)
    }
  }, [active])

  return null
}

export function TransferProgress({ label, completed, total, detail }: { label: string; completed?: number; total?: number | null; detail?: string }) {
  const id = `transfer-${label.replace(/\W+/g, "-").toLowerCase()}`
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-white" id={id} role="status">{label}</p>
      <progress aria-labelledby={id} className="block h-2.5 w-full accent-neon" max={total || 1} value={total ? completed ?? 0 : undefined} />
      {detail && <p className="text-xs text-neutral-300">{detail}</p>}
      <p className="text-xs text-amber-300">{transferWarning}</p>
    </div>
  )
}
