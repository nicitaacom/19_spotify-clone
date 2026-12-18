import { useCallback, useEffect, useRef, useState } from "react"
import type React from "react"
import { usePathname, useRouter } from "next/navigation"
import { toast } from "react-hot-toast"

import useCreatePlaylistModal from "@/hooks/useCreatePlaylistModal"
import { useAutoFocus } from "@/hooks/useAutoFocus"
import type { PlaylistOption } from "@/types"
import supabaseClient from "@/libs/supabaseClient"
import { errorText } from "@/libs/errorText"
import { getPlaylistSlug, getPlaylistSlugPreservingCase } from "@/libs/helpers"

function useSelectCreatedPlaylist(
  isOpen: boolean,
  fetchPlaylists: () => Promise<PlaylistOption[]>,
  setSelectedPlaylist: React.Dispatch<React.SetStateAction<PlaylistOption | null>>,
  setPlaylistSearch: React.Dispatch<React.SetStateAction<string>>,
) {
  // Re-fetch playlists when create modal closes (user may have just created one)
  const createModalWasOpen = useRef(false)

  useEffect(() => {
    const createPlaylistStore = useCreatePlaylistModal.getState()
    const createdId = createPlaylistStore.createdPlaylistId

    if (isOpen) {
      createModalWasOpen.current = true
    } else if (createModalWasOpen.current) {
      createModalWasOpen.current = false
      void fetchPlaylists().then(mapped => {
        if (!createdId || !mapped) return
        const created = mapped.find(playlist => playlist.id === createdId)

        if (created) {
          setSelectedPlaylist(created)
          setPlaylistSearch("")
        }

        const playlistState = useCreatePlaylistModal.getState()
        if (playlistState.createdPlaylistId !== null) playlistState.setCreatedPlaylistId(null)
      })
    }
  }, [isOpen, fetchPlaylists, setSelectedPlaylist, setPlaylistSearch])
}

export function useSongUploadPlaylists(isOpen: boolean, createPlaylistOpen: boolean, userId: string, setUploadError: (message: string) => void) {
  const [playlists, setPlaylists] = useState<PlaylistOption[]>([])
  const [playlistSearch, setPlaylistSearch] = useState("")
  const [selectedPlaylist, setSelectedPlaylist] = useState<PlaylistOption | null>(null)
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null)
  const [playlistSlugDraft, setPlaylistSlugDraft] = useState("")
  const [playlistSlugError, setPlaylistSlugError] = useState("")
  const [isSavingPlaylistSlug, setIsSavingPlaylistSlug] = useState(false)

  const playlistSlugInputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const pathname = usePathname()
  const playlistSlug = pathname?.match(/^\/playlists\/([^/]+)\/?$/)?.[1]
  useAutoFocus(playlistSlugInputRef, editingPlaylistId !== null, 50)

  const fetchPlaylists = useCallback(async () => {
    if (!userId) return []
    const { data, error } = await supabaseClient
      .from("19_playlists")
      .select("id, slug, title, updated_at, visibility")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })

    if (error) {
      setUploadError(errorText(error))
      return []
    } else {
      const mapped: PlaylistOption[] = (data ?? []).map(p => ({
        id: String(p.id),
        slug: p.slug,
        title: p.title,
        updated_at: p.updated_at,
        visibility: p.visibility,
      }))
      setPlaylists(mapped)
      // If we had a selected playlist, keep it in sync (e.g. after rename)
      setSelectedPlaylist(prev => prev
        ? (mapped.find(p => p.id === prev.id) ?? null)
        : (mapped.find(p => p.slug === decodeURIComponent(playlistSlug ?? "")) ?? null))

      return mapped
    }
  }, [userId, playlistSlug, setUploadError])

  const playlistsResetKey = `${isOpen}:${userId}`
  const [prevPlaylistsResetKey, setPrevPlaylistsResetKey] = useState(playlistsResetKey)

  if (playlistsResetKey !== prevPlaylistsResetKey) {
    setPrevPlaylistsResetKey(playlistsResetKey)

    if (!isOpen || !userId) {
      setPlaylists([])
      setSelectedPlaylist(null)
    }
  }

  useEffect(() => {
    if (!isOpen || !userId) return

    const runFetchPlaylists = async () => {
      await fetchPlaylists()
    }

    runFetchPlaylists()
  }, [isOpen, userId, fetchPlaylists])

  useSelectCreatedPlaylist(createPlaylistOpen, fetchPlaylists, setSelectedPlaylist, setPlaylistSearch)

  const savePlaylistSlug = async (event: React.SyntheticEvent, playlist: PlaylistOption) => {
    event.preventDefault()
    event.stopPropagation()

    if (!userId) {
      setPlaylistSlugError("Sign in to edit this playlist URL.")
      toast.error("Sign in to edit this playlist URL.")
      return
    }

    const trimmedSlug = playlistSlugDraft.trim()

    if (!trimmedSlug) {
      setPlaylistSlugError("Enter a playlist URL slug.")
      toast.error("Enter a playlist URL slug.")
      return
    }

    const slug = getPlaylistSlugPreservingCase(trimmedSlug)

    if (slug === playlist.slug) {
      setEditingPlaylistId(null)
      setPlaylistSlugDraft("")
      setPlaylistSlugError("")
      return
    }

    setIsSavingPlaylistSlug(true)
    setPlaylistSlugError("")

    try {
      const { data, error } = await supabaseClient
        .from("19_playlists")
        .update({ slug, updated_at: new Date().toISOString() })
        .eq("id", playlist.id)
        .eq("user_id", userId)
        .select("id")
        .maybeSingle()

      if (error) {
        if (error.code === "23505") throw new Error("That playlist URL is already in use.")
        throw error
      }

      if (!data) throw new Error(`Playlist URL update matched no row for id ${playlist.id}.`)

      setPlaylists(current => current.map(item => item.id === playlist.id ? { ...item, slug } : item))
      setSelectedPlaylist(current => current?.id === playlist.id ? { ...current, slug } : current)
      setEditingPlaylistId(null)
      setPlaylistSlugDraft("")
      if (playlistSlug === playlist.slug) router.replace(`/playlists/${slug}`)
      router.refresh()
      toast.success("Playlist URL updated.")
    } catch (error) {
      const message = errorText(error)
      setPlaylistSlugError(message)
      toast.error(message)
    } finally {
      setIsSavingPlaylistSlug(false)
    }
  }

  const togglePlaylistSlugEditor = (event: React.MouseEvent<HTMLButtonElement>, playlist: PlaylistOption) => {
    event.preventDefault()
    event.stopPropagation()

    if (editingPlaylistId === playlist.id) {
      setEditingPlaylistId(null)
      setPlaylistSlugDraft("")
      setPlaylistSlugError("")
      return
    }

    setEditingPlaylistId(playlist.id)
    const generatedSlug = getPlaylistSlug(playlist.title)

    setPlaylistSlugDraft(
      generatedSlug === playlist.slug
        ? getPlaylistSlugPreservingCase(playlist.title)
        : playlist.slug,
    )

    setPlaylistSlugError("")
  }

  const handlePlaylistSlugKeyDown = (event: React.KeyboardEvent<HTMLInputElement>, playlist: PlaylistOption) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      setEditingPlaylistId(null)
      setPlaylistSlugDraft("")
      setPlaylistSlugError("")
      return
    }

    if (event.key !== "Enter") return
    event.preventDefault()
    event.stopPropagation()
    void savePlaylistSlug(event, playlist)
  }

  const cancelPlaylistSlugEdit = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setEditingPlaylistId(null)
    setPlaylistSlugDraft("")
    setPlaylistSlugError("")
  }

  const resetPlaylistSelection = () => {
    setSelectedPlaylist(null)
    setPlaylistSearch("")
    setEditingPlaylistId(null)
    setPlaylistSlugDraft("")
    setPlaylistSlugError("")
  }

  const playlistQuery = playlistSearch.trim().toLocaleLowerCase()
  const filteredPlaylists = playlists.filter(playlist => playlist.title.toLocaleLowerCase().includes(playlistQuery))

  return {
    playlists, filteredPlaylists, playlistSearch, setPlaylistSearch, selectedPlaylist, setSelectedPlaylist,
    editingPlaylistId, playlistSlugDraft, setPlaylistSlugDraft, playlistSlugError, setPlaylistSlugError,
    isSavingPlaylistSlug, playlistSlugInputRef, savePlaylistSlug, togglePlaylistSlugEditor,
    handlePlaylistSlugKeyDown, cancelPlaylistSlugEdit, resetPlaylistSelection,
  }
}
