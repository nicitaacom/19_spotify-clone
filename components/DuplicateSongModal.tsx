"use client"

import { useEffect, useRef, useState } from "react"
import { useStore } from "zustand"
import { createStore } from "zustand/vanilla"
import Modal from "./Modal"
import Input from "./Input"
import Button from "./Button"
import { SongTagsInput } from "./SongTagsInput"
import { errorText, readJsonBody } from "@/libs/errorText"
import type { SongUploadConflict } from "@/libs/songCreateGuard"
import { musicTextPattern } from "@/libs/musicTextMatch"
import { songTagsWithDraft } from "@/libs/songTags"

function useTagEditorFocus(editingTags: boolean) {
  const editTagsButton = useRef<HTMLButtonElement>(null)
  const tagForm = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!editingTags) return
    const form = tagForm.current
    const input = form?.querySelector<HTMLInputElement>("[data-song-tags-input]:enabled")
    const focusTarget = input ?? form
    const returnFocus = editTagsButton.current
    focusTarget?.focus({ preventScroll: true })
    return () => returnFocus?.focus({ preventScroll: true })
  }, [editingTags])
  return { editTagsButton, tagForm }
}

interface DuplicateSongState {
  title: string
  setTitle: (title: string) => void

  error: string
  setError: (error: string) => void

  tagDraft: string[] | null
  setTagDraft: (tagDraft: string[] | null) => void

  tagError: string
  setTagError: (tagError: string) => void

  savingTags: boolean
  setSavingTags: (savingTags: boolean) => void

  tagsSaved: boolean
  setTagsSaved: (tagsSaved: boolean) => void

  cancelTagEdit: () => void
}

function createDuplicateSongState(initialTitle: string) {
  return createStore<DuplicateSongState>()(set => ({
    title: initialTitle,
    setTitle: title => set({ title }),

    error: "",
    setError: error => set({ error }),

    tagDraft: null,
    setTagDraft: tagDraft => set({ tagDraft }),

    tagError: "",
    setTagError: tagError => set({ tagError }),

    savingTags: false,
    setSavingTags: savingTags => set({ savingTags }),

    tagsSaved: false,
    setTagsSaved: tagsSaved => set({ tagsSaved }),

    cancelTagEdit: () => set({ tagDraft: null }),
  }))
}

export default function DuplicateSongModal({ song, onTagsSaved, onRename, onReplace, onCancel }: {
  song: SongUploadConflict
  onTagsSaved: (id: number, tags: string[]) => void
  onRename: (title: string) => void
  onReplace: () => void
  onCancel: () => void
}) {
  const [store] = useState(() => createDuplicateSongState(`${song.title} (copy)`))
  const { title, error, tagDraft, tagError, savingTags, tagsSaved, setTitle, setError, setTagDraft, setTagError, setSavingTags, setTagsSaved, cancelTagEdit } = useStore(store)
  const savingTagsRef = useRef(false)
  const editingTags = tagDraft !== null
  const { editTagsButton, tagForm } = useTagEditorFocus(editingTags)
  const canReplace = song.canReplace ?? true
  const playlists = song.playlistTitles?.join(", ") || (song.playlistTitles ? "No playlists found" : "Playlist details unavailable")
  const tags = song.tags?.join(", ") || (song.tags ? "No tags" : "Tag details unavailable")

  const editTags = () => {
    setTagError("")
    setTagDraft(song.tags ?? [])
  }

  const handleOpenChange = (open: boolean) => {
    if (open || savingTagsRef.current) return
    if (editingTags) cancelTagEdit()
    else onCancel()
  }

  const saveTags = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!tagDraft || savingTagsRef.current) return
    const input = event.currentTarget.querySelector<HTMLInputElement>("[data-song-tags-input]")
    savingTagsRef.current = true
    setSavingTags(true)
    setTagError("")
    try {
      const tags = songTagsWithDraft(tagDraft, input?.value ?? "", Number(input?.dataset.insertIndex ?? tagDraft.length))
      const response = await fetch(`/api/songs/${song.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tags }),
      })
      const saved = await readJsonBody<{ tags: string[] }>(response, "Save existing song tags")
      if (!Array.isArray(saved?.tags)) throw new Error("The server did not confirm the saved tags.")
      onTagsSaved(song.id, saved.tags)
      setTagDraft(null)
      setTagsSaved(true)
    } catch (issue) {
      setTagError(errorText(issue))
    } finally {
      savingTagsRef.current = false
      setSavingTags(false)
    }
  }

  const uploadWithNewName = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const newTitle = title.trim()
    const sameTitle = new RegExp(`^${musicTextPattern(song.title)}$`, "i").test(newTitle)
    if (!newTitle || sameTitle) {
      setError("Enter a different song title to upload a separate copy.")
      return
    }
    onRename(newTitle)
  }

  return (
    <Modal
      isOpen
      onChange={handleOpenChange}
      title={`“${song.title}” already exists`}
      description="Details for the existing song."
      contentClassName="h-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto md:max-w-[500px]"
      descriptionClassName="sr-only"
      titleClassName="pr-8 text-left"
      isShowCloseButton={!savingTags}
      onOpenAutoFocus={event => {
        event.preventDefault()
        document.getElementById("duplicate-song-title")?.focus()
      }}>
      <dl className="mb-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-md border border-white/10 bg-elevated p-3 text-sm">
        <dt className="text-neutral-400">Artist</dt>
        <dd className="break-words">{song.author || "Unknown artist"}</dd>
        <dt className="text-neutral-400">Playlists</dt>
        <dd className="break-words">{playlists}</dd>
        <dt className="text-neutral-400">Tags</dt>
        <dd className="flex items-start justify-between gap-2">
          <span className="max-h-[4.5rem] min-w-0 overflow-y-auto overscroll-contain break-words">{tags}</span>
          {song.tags && (
            <button type="button" ref={editTagsButton} onClick={editTags} disabled={editingTags} className="shrink-0 font-semibold text-neon hover:underline disabled:opacity-50 disabled:no-underline">
              Edit tags
            </button>
          )}
        </dd>
      </dl>
      {tagsSaved && <p role="status" className={`mb-4 text-sm text-neon${editingTags ? " invisible" : ""}`}>Tags saved.</p>}
      <div className="relative">
        <form onSubmit={uploadWithNewName} inert={editingTags} className={`space-y-4${editingTags ? " invisible" : ""}`}>
          <div>
            <label htmlFor="duplicate-song-title" className="mb-2 block text-sm text-neutral-300">New song title</label>
            <Input
              id="duplicate-song-title"
              value={title}
              onChange={event => { setTitle(event.target.value); setError("") }}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "duplicate-song-error" : undefined}
            />
            {error && <p id="duplicate-song-error" role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
          </div>
          <Button type="submit">Upload with new name</Button>
          {canReplace && (
            <div className="border-t border-white/10 pt-4">
              <button type="button" onClick={onReplace} className="w-full rounded-full border border-neon/30 bg-elevated px-4 py-3 font-semibold text-neon hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-neon">
                Replace existing song
              </button>
              <p className="mt-2 text-sm text-neutral-400">Replace its audio, cover, and details. Keep its playlist links and likes.</p>
            </div>
          )}
          <button type="button" onClick={onCancel} className="w-full rounded-full px-4 py-3 font-semibold text-neutral-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-neon">
            Don’t upload
          </button>
        </form>
        {tagDraft && (
          <form ref={tagForm} tabIndex={-1} aria-label="Edit existing song tags" onSubmit={saveTags} className="absolute inset-0 space-y-3 overflow-y-auto overscroll-contain focus:outline-none">
            <SongTagsInput id="duplicate-song-tags" value={tagDraft} onChange={setTagDraft} disabled={savingTags} compact />
            {tagError && <p role="alert" className="text-sm text-red-300">{tagError}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={cancelTagEdit} disabled={savingTags} className="rounded-full px-2 py-2 font-semibold text-neutral-300 hover:bg-white/10 disabled:opacity-50">Cancel tag edits</button>
              <Button type="submit" disabled={savingTags} className="px-2 py-2">{savingTags ? "Saving tags…" : "Save tags"}</Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
