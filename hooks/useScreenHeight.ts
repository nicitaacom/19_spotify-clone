import { useEffect, useState } from "react"

export const useScreenHeight = (isCompactThreshold: number) => {
  const [screenHeight, setScreenHeight] = useState(0)
  const isCompact = screenHeight > 0 && screenHeight < isCompactThreshold

  useEffect(() => {
    const update = () => setScreenHeight(window.innerHeight)
    update()
    window.addEventListener("resize", update)
    window.addEventListener("orientationchange", update)
    return () => {
      window.removeEventListener("resize", update)
      window.removeEventListener("orientationchange", update)
    }
  }, [])

  return { screenHeight, isCompact }
}
