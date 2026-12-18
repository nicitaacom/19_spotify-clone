"use client"

import { useState } from "react"
import { useStore } from "zustand"
import { createStore } from "zustand/vanilla"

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

export default function useDuplicateSong(initialTitle: string) {
  const [store] = useState(() => createDuplicateSongState(initialTitle))
  return useStore(store)
}
