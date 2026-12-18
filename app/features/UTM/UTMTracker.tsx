"use client"

import { useEffect } from "react"

import { computeFingerprint } from "@/app/utils/computeFingerprint"
import { trackVisitAction } from "@/app/actions/trackVisitAction"
import { readIsPlayOnPhone } from "@/hooks/usePlayOnPhone"
import { isIframeAuthInThisTab } from "@/app/utils/isIframeAuth"

const UTM_PARAM_NAMES = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"]
const DEVICE_ID_STORAGE_KEY = "deviceIdStore"

function readStoredDeviceId(): string | null {
  try {
    const stored = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)
    if (!stored) return null
    const deviceId = JSON.parse(stored)?.state?.storedDeviceId
    return typeof deviceId === "string" ? deviceId : null
  } catch {
    return null
  }
}

function saveStoredDeviceId(storedDeviceId: string | null): void {
  try {
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, JSON.stringify({ state: { storedDeviceId }, version: 0 }))
  } catch {
    // The visit can still be attributed when browser storage is blocked.
  }
}

export function UTMTracker() {
  useEffect(() => {
    const params = Object.fromEntries(new URLSearchParams(window.location.search).entries())
    const currentUrl = window.location.href
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC"

    // a refresh must not re-attribute the visit, so the params leave the address bar once they are sent
    function stripUTMParamsFromUrl() {
      const remainingParams = new URLSearchParams(window.location.search)
      let removed = false

      for (const utmParamName of UTM_PARAM_NAMES) {
        if (!remainingParams.has(utmParamName)) continue
        remainingParams.delete(utmParamName)
        removed = true
      }

      if (!removed) return

      const search = remainingParams.toString()
      const url = window.location.pathname + (search ? `?${search}` : "") + window.location.hash
      // Next wraps history.replaceState and fetches the page again. The prototype call only updates the address bar.
      History.prototype.replaceState.call(window.history, window.history.state, "", url)
    }

    // even with no UTM params the visit is still tracked, as organic / direct
    async function trackVisit() {
      const storedDeviceId = readStoredDeviceId()

      // phase 1 - layer 1 sends what localStorage holds, the server tries layers 1-3 and answers
      const trackVisitResp = await trackVisitAction(storedDeviceId, params, currentUrl, timezone)

      if ("storedDeviceId" in trackVisitResp) {
        saveStoredDeviceId(trackVisitResp.storedDeviceId)
        return
      }

      // phase 2 - layers 1-3 all missed, so the canvas + WebGL reads happen here and only here.
      // "" tells the server the browser gave nothing, so it mints a new id instead of asking again.
      const fingerprint = await computeFingerprint().catch(() => "")
      const fingerprintTrackVisitResp = await trackVisitAction(storedDeviceId, params, currentUrl, timezone, fingerprint)
      if ("storedDeviceId" in fingerprintTrackVisitResp) saveStoredDeviceId(fingerprintTrackVisitResp.storedDeviceId)
    }

    trackVisit()
      .catch(error => console.error("UTMTracker trackVisitAction failed - no utm_stats row for this visit", error))
      .finally(stripUTMParamsFromUrl)
  }, [])

  // Reads both iframe flags on the very first page, so they stick for the whole life of the iframe
  // (app/utils/stickyQueryFlag.ts). Needed because their own readers come late: usePlayOnPhone lives in the
  // player, which mounts only once a song plays - and by then a click on a playlist has already replaced
  // `/?playOnPhone=1&is_iframe=true` with `/playlists/<slug>`, so the player saw an empty query and the
  // laptop played the song (2026-11-02, headless check against the live site: playOnPhone stored = null).
  useEffect(() => {
    readIsPlayOnPhone()
    isIframeAuthInThisTab()
  }, [])

  return null
}
