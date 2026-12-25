"use client"

import { useState } from "react"
import Image, { ImageProps } from "next/image"

const PLACEHOLDER_SRC = "/favicon.png"

interface CoverImageProps extends Omit<ImageProps, "src" | "onError"> {
  src: string | null
}

// `sizes` names the box width, but most covers are 16:9 and the boxes crop them to a square: a 48px box
// got a 48x27 copy, stretched to 48px tall. Ask for the width whose 16:9 height fills the box.
// Only the px widths change - a px inside a media condition is followed by ")".
const widthsFor16by9 = (sizes?: string) =>
  sizes?.replace(/(\d+)px(?!\))/g, (_match, boxWidth: string) => `${Math.ceil((Number(boxWidth) * 16) / 9)}px`)

/**
 * Wraps next/image for song/playlist covers. A cover URL can point at a file that no longer
 * exists in Storage (see app/features/backup/dev_readme-backup.md's "Failed iterations" #7 — most
 * commonly a backup restore that skipped re-uploading an image) — this falls back to the
 * placeholder on load failure instead of rendering a broken-image icon.
 */
const CoverImage: React.FC<CoverImageProps> = ({ src, alt, ...imageProps }) => {
  const [hasError, setHasError] = useState(false)

  return (
    <Image
      {...imageProps}
      sizes={widthsFor16by9(imageProps.sizes)}
      alt={alt}
      src={hasError || !src ? PLACEHOLDER_SRC : src}
      onError={() => setHasError(true)}
    />
  )
}

export default CoverImage
