"use client"
import { useRef, useState } from "react"
import { FiChevronRight, FiPlus, FiX } from "react-icons/fi"
import { errorText } from "@/libs/errorText"
import { normalizeSongTags, songTagsWithDraft, MAX_SONG_TAGS, MAX_SONG_TAG_LENGTH, SONG_TAG_SUGGESTIONS } from "@/libs/songTags"

export function SongTagsInput({ value, onChange, disabled = false, id = "song-tags", playlistTags = [], excludedTags = [], playlistLabel = "", playlistNote = "", showGeneralSuggestions = true, compact = false }: {
  value: string[]
  onChange: (tags: string[]) => void
  disabled?: boolean
  id?: string
  playlistTags?: string[]
  excludedTags?: string[]
  playlistLabel?: string
  playlistNote?: string
  showGeneralSuggestions?: boolean
  compact?: boolean
}) {
  const [draft, setDraft] = useState(""), [error, setError] = useState("")
  const [insertAfter, setInsertAfter] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const insertIndex = insertAfter !== null && value.includes(insertAfter) ? value.indexOf(insertAfter) + 1 : value.length
  const suggestionsRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startScrollLeft: number; scrollScale: number; moved: boolean } | null>(null)
  const suppressClickRef = useRef(false)
  const playlistSuggestions = playlistTags.filter(tag => !value.includes(tag))
  const suggestions = showGeneralSuggestions ? SONG_TAG_SUGGESTIONS.filter(tag => !value.includes(tag) && !playlistTags.includes(tag) && !excludedTags.includes(tag)) : []

  const showMoreSuggestions = () => {
    const suggestionsElement = suggestionsRef.current
    if (!suggestionsElement) return

    const isAtEnd = suggestionsElement.scrollLeft + suggestionsElement.clientWidth >= suggestionsElement.scrollWidth - 1
    suggestionsElement.scrollBy({
      left: isAtEnd ? -suggestionsElement.scrollLeft : Math.max(120, suggestionsElement.clientWidth * 0.75),
      behavior: "smooth",
    })
  }

  const add = (candidate = draft) => {
    if (!candidate.trim() || disabled) return
    try {
      const next = songTagsWithDraft(value, candidate, insertIndex)
      const prefix = normalizeSongTags([...value.slice(0, insertIndex), ...candidate.split(/[,\r\n]+/)])
      onChange(next)
      setInsertAfter(prefix.at(-1) ?? null)
      if (candidate === draft) setDraft("")
      setError("")
    } catch (issue) { setError(errorText(issue)) }
  }
  const remove = (tag: string) => { onChange(value.filter(item => item !== tag)); setError("") }

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text")
    if (!/[,\r\n]/.test(pasted)) return
    event.preventDefault()
    const input = event.currentTarget
    const combined = draft.slice(0, input.selectionStart ?? draft.length) + pasted + draft.slice(input.selectionEnd ?? draft.length)
    try {
      const next = songTagsWithDraft(value, combined, insertIndex)
      const prefix = normalizeSongTags([...value.slice(0, insertIndex), ...combined.split(/[,\r\n]+/)])
      onChange(next)
      setInsertAfter(prefix.at(-1) ?? null)
      setDraft("")
      setError("")
    } catch (issue) { setDraft(combined.replace(/[\r\n]+/g, ",")); setError(errorText(issue)) }
  }

  const handleSuggestionsPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return
    const scroller = event.currentTarget
    const { width } = scroller.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: scroller.scrollLeft,
      scrollScale: width ? scroller.offsetWidth / width : 1,
      moved: false,
    }
  }
  const handleSuggestionsPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return

    const distance = event.clientX - drag.startX
    if (Math.abs(distance) > 3) {
      drag.moved = true
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId)
    }
    if (!drag.moved) return
    event.currentTarget.scrollLeft = drag.startScrollLeft - distance * drag.scrollScale
  }
  const finishSuggestionsDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    suppressClickRef.current = drag.moved
    dragRef.current = null
  }
  const handleSuggestionsClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return
    event.preventDefault()
    event.stopPropagation()
    suppressClickRef.current = false
  }

  return (
    <div className={compact ? "min-w-0 space-y-1" : "min-w-0 space-y-2"}>
      <label htmlFor={id} className="block text-sm text-neutral-300">Tags (image that comes with music)</label>
      <div className={`flex max-h-[4.5rem] min-w-0 flex-wrap items-center gap-1.5 overflow-y-auto overscroll-contain rounded-md border border-white/10 bg-elevated px-2 focus-within:border-neon/50 focus-within:ring-1 focus-within:ring-neon/30 ${compact ? "py-1" : "py-1.5"}`}>
        {value.slice(0, insertIndex).map(tag => (
          <span key={tag} className="inline-flex max-w-full items-center gap-0.5 rounded-full border border-neon/30 bg-neon/10 py-0.5 pl-2 pr-0.5 text-[11px] text-neon">
            <span className="min-w-0 break-words">{tag}</span>
            <button type="button" disabled={disabled || value.length >= MAX_SONG_TAGS} aria-label={`Insert tag after ${tag}`} onClick={() => { setInsertAfter(tag); requestAnimationFrame(() => inputRef.current?.focus()) }}
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-neon/20 disabled:opacity-50"><FiPlus size={12} /></button>
            <button type="button" disabled={disabled} aria-label={`Remove tag ${tag}`} onClick={() => remove(tag)}
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-neon/20 disabled:opacity-50"><FiX size={12} /></button>
          </span>
        ))}
        <input ref={inputRef} id={id} name="songTagDraft" data-song-tags-input data-insert-index={insertIndex} value={draft} disabled={disabled || value.length >= MAX_SONG_TAGS}
          size={1}
          placeholder="Add a tag (Enter or comma)" title="Add a tag (Enter or comma)" maxLength={MAX_SONG_TAG_LENGTH * MAX_SONG_TAGS}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`} aria-invalid={Boolean(error)}
          onChange={event => { setDraft(event.target.value); setError("") }}
          onPaste={handlePaste}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) return
            if (event.key === "Enter" || event.key === ",") { event.preventDefault(); event.stopPropagation(); add() }
            else if (event.key === "Backspace" && !draft && insertIndex > 0) { event.preventDefault(); const previous = value[insertIndex - 2] ?? null; remove(value[insertIndex - 1]); setInsertAfter(previous) }
          }}
          className={`w-0 flex-1 border-0 bg-transparent text-sm text-white outline-none placeholder:text-neutral-500 disabled:opacity-50 ${compact ? "min-w-[4rem] py-1" : "min-w-[7rem] py-1.5"}`} />
        <button type="button" disabled={disabled || !draft.trim() || value.length >= MAX_SONG_TAGS}
          onClick={() => add()} aria-label="Add tag" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-neon hover:bg-neon/10 disabled:opacity-40"><FiPlus size={16} /></button>
        {value.slice(insertIndex).map(tag => (
          <span key={tag} className="inline-flex max-w-full items-center gap-0.5 rounded-full border border-neon/30 bg-neon/10 py-0.5 pl-2 pr-0.5 text-[11px] text-neon">
            <span className="min-w-0 break-words">{tag}</span>
            <button type="button" disabled={disabled || value.length >= MAX_SONG_TAGS} aria-label={`Insert tag after ${tag}`} onClick={() => { setInsertAfter(tag); requestAnimationFrame(() => inputRef.current?.focus()) }}
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-neon/20 disabled:opacity-50"><FiPlus size={12} /></button>
            <button type="button" disabled={disabled} aria-label={`Remove tag ${tag}`} onClick={() => remove(tag)}
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-neon/20 disabled:opacity-50"><FiX size={12} /></button>
          </span>
        ))}
      </div>
      <div id={`${id}-help`} className="flex min-w-0 items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs text-neutral-400">
          {value.length}/{MAX_SONG_TAGS} · Use + on a tag to insert after it; paste lines to add multiple tags{(playlistNote || playlistLabel) ? ` · ${playlistNote || playlistLabel}` : ""}
        </p>
      </div>
      {error && <p id={`${id}-error`} role="alert" className="text-xs text-red-300">{error}</p>}
      <div role="group" aria-label={playlistLabel ? `Suggested tags, ${playlistLabel}` : "Suggested tags"} className="min-w-0">
        <div className="relative min-w-0">
          <div
            ref={suggestionsRef}
            onPointerDown={handleSuggestionsPointerDown}
            onPointerMove={handleSuggestionsPointerMove}
            onPointerUp={finishSuggestionsDrag}
            onPointerCancel={finishSuggestionsDrag}
            onClickCapture={handleSuggestionsClickCapture}
            className="flex min-h-8 min-w-0 cursor-grab touch-pan-y select-none items-center gap-1.5 overflow-x-auto whitespace-nowrap pr-8 active:cursor-grabbing [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {playlistSuggestions.map(tag => (
              <button key={`playlist-${tag}`} type="button" disabled={disabled || value.length >= MAX_SONG_TAGS} onClick={() => add(tag)}
                className="shrink-0 rounded-full border border-neon/40 bg-neon/10 px-2 py-0.5 text-[11px] text-neon hover:bg-neon/20 disabled:opacity-40">+ {tag}</button>
            ))}
            {suggestions.map(tag => (
              <button key={tag} type="button" disabled={disabled || value.length >= MAX_SONG_TAGS} onClick={() => add(tag)}
                className="shrink-0 rounded-full border border-white/10 px-2 py-0.5 text-[11px] text-neutral-400 hover:border-neon/40 hover:text-neon disabled:opacity-40">+ {tag}</button>
            ))}
          </div>
          {(playlistSuggestions.length > 0 || suggestions.length > 0) && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-surface to-transparent"
              />
              <button
                type="button"
                aria-label="Show more suggested tags"
                onClick={showMoreSuggestions}
                className="absolute right-0 top-1/2 z-20 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-surface text-neutral-300 transition hover:text-neon">
                <FiChevronRight size={18} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
