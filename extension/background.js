// F10 pressed in another tab: the music.jokik.fi tab plays or pauses.
// The tab making sound goes first, else the one used last.
chrome.runtime.onMessage.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: "https://music.jokik.fi/*" })
  const [tab] = tabs.sort((a, b) => Number(b.audible) - Number(a.audible) || b.lastAccessed - a.lastAccessed)
  if (tab) await chrome.tabs.sendMessage(tab.id, "play-pause")
})
