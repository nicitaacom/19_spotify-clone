"use client"

import Input from "@/components/Input"

interface Props {
  price: string
  youtube: string
  onPrice: (value: string) => void
  onYoutube: (value: string) => void
  disabled?: boolean
  compact?: boolean
}

export default function PlaylistCommerceFields({ price, youtube, onPrice, onYoutube, disabled, compact = false }: Props) {
  const inputClassName = compact ? "py-2" : undefined

  return (
    <fieldset disabled={disabled} className={compact ? "min-w-0 space-y-2.5 border-t border-white/10 pt-2.5" : "space-y-4 rounded-xl border border-neon/15 bg-neon/5 p-4"}>
      <legend className={compact ? "pr-2 text-sm font-semibold text-white" : "px-2 text-sm font-medium text-neon"}>Playlist access</legend>
      <label className={`block text-sm text-neutral-300 ${compact ? "space-y-1" : "space-y-2"}`}>
        <span>One-time price (USD)</span>
        <Input
          type="number"
          className={inputClassName}
          required
          min="1"
          max="10"
          step="0.01"
          value={price}
          onChange={e => onPrice(e.target.value)}
        />
        <span className="block text-xs text-neutral-400">
          $1–$10. Future additions are included for existing buyers.
        </span>
      </label>
      <label className={`block text-sm text-neutral-300 ${compact ? "space-y-1" : "space-y-2"}`}>
        <span>
          YouTube playlist link <span className="text-neon">*</span>
        </span>
        <Input
          type="url"
          className={inputClassName}
          required
          value={youtube}
          onChange={e => onYoutube(e.target.value)}
          placeholder="https://www.youtube.com/playlist?list=…"
        />
        <span className="block text-xs leading-5 text-neutral-400">
          Required. Revealed after purchase; buyers are welcome to share it.
        </span>
      </label>
    </fieldset>
  )
}
