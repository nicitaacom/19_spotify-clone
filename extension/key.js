// Runs in every tab. A page gets keys only while its own tab is in front, so each tab listens for F10 itself.

if (location.origin === "https://music.jokik.fi") {
  // the site's own keys already work while it is in front, this is for F10 pressed in another tab
  chrome.runtime.onMessage.addListener(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " " }))
  })
} else {
  window.addEventListener(
    "keydown",
    event => {
      if (event.code !== "F10" || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
      // else the browser opens its menu on F10
      event.preventDefault()
      chrome.runtime.sendMessage("play-pause")
    },
    true,
  )
}
