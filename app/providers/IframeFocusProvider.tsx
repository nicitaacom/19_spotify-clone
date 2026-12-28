"use client"

import { useEffect } from "react"

// outreach-tool holds this site in an iframe while a note gets typed next to it. A dialog's focus trap calls .focus() on
// its own each time a node leaves the dialog (the play / pause icon of a song row), and that takes the focus out of the
// note. In an iframe .focus() works once this site has the focus itself: a click or a key press inside it
export default function IframeFocusProvider() {
  useEffect(() => {
    if (window.parent === window) return
    const nativeFocus = HTMLElement.prototype.focus

    HTMLElement.prototype.focus = function (options) {
      if (document.hasFocus()) nativeFocus.call(this, options)
    }

    return () => {
      HTMLElement.prototype.focus = nativeFocus
    }
  }, [])

  return null
}
