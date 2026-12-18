"use client"

import React, { useRef, useState, useEffect, useCallback } from "react"
import { createPortal } from "react-dom"
import { FieldValues, SubmitHandler, useForm, useWatch } from "react-hook-form"
import { toast } from "react-hot-toast"
import { usePathname, useRouter } from "next/navigation"
import Image from "next/image"
import { FiEdit2, FiPlus, FiCheck, FiX, FiCornerDownLeft } from "react-icons/fi"

import useUploadModal from "@/hooks/useUploadModal"
import { invalidateSongPlayUrl } from "@/libs/songPlayUrlCache"
import useCreatePlaylistModal from "@/hooks/useCreatePlaylistModal"
import { useAutoFocus } from "@/hooks/useAutoFocus"
import { useHotkey } from "@/hooks/useHotkey"
import { useUser } from "@/app/providers/UserProvider"
import { useVerifyHuman } from "@/hooks/useVerifyHuman"
import { verifyTurnstileTokenFn } from "@/app/utils/verifyTurnstileToken"
import { PlaylistOption } from "@/types"
import supabaseClient from "@/libs/supabaseClient"
import { errorText, httpErrorMessage } from "@/libs/errorText"
import { isSameSongExistsMessage, readSongUploadConflict, sameSongErrorText, SongUploadConflictError, type SongUploadConflict } from "@/libs/songCreateGuard"
import { playlistTagDismissalKey, readDismissedPlaylistTags, writeDismissedPlaylistTags } from "@/libs/playlistTagDismissals"
import {
  byteSendPercent,
  formatTimeLeft,
  remainingSendMs,
  SEND_QUIET_MS,
  STORED_CHECK_MS,
  storePercent,
  storeWaitLimitMs,
  uploadButtonLabel,
} from "@/libs/uploadProgress"
import { getPlaylistSlug, getPlaylistSlugPreservingCase } from "@/libs/helpers"

import AccessCheckbox from "./AccessCheckbox"
import Modal from "./Modal"
import Input from "./Input"
import Button from "./Button"
import DuplicateSongModal from "./DuplicateSongModal"
import TurnstileChallenge from "./turnstile/TurnstileChallenge"
import { SongTagsInput } from "./SongTagsInput"
import { filterDismissedPlaylistTags, MAX_ENTERED_SONG_TAGS, removedPlaylistTags, songTagsWithDraft } from "@/libs/songTags"
import { fetchBilingualSongTags } from "@/libs/fetchBilingualSongTags"
import { usePlaylistRecentTags } from "@/hooks/usePlaylistRecentTags"
import { useDocumentDrag } from "@/app/(site)/slow-and-reverb/hooks/useDocumentDrag"
import { IMAGE_MIME_BY_EXTENSION } from "@/libs/imageFiles"
import { SONG_FILE_ACCEPT, coverTypeToStamp, isCoverImageFile, songInputError, splitDroppedFiles } from "@/libs/droppedFileKind"
import { useWarnBeforeUnload } from "@/hooks/useWarnBeforeUnload"
import { useSongDuplicatePreview, type SelectedSongMetadata } from "@/hooks/useSongDuplicatePreview"
import { useScreenHeight } from "@/hooks/useScreenHeight"

// Show Turnstile challenge on ~10% of uploads
const TURNSTILE_PROBABILITY = 0.1
const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif"
const CREATE_SONG_HOTKEY_MODIFIERS: Array<"ctrl"> = ["ctrl"]
let songCreateBusy = false

const isSupportedCoverImage = (file: File) => isCoverImageFile(file.name, file.type)

function getSongFileDetails(fileName: string, taggedTitle?: string, taggedAuthor?: string) {
  const stem = fileName.replace(/\.[^.]+$/, "").replace(/[._]+/g, " ").trim()
  const pair = /^(.+?)\s+[-–—]\s+(.+)$/.exec(stem)
  const author = taggedAuthor?.trim() || pair?.[1].trim() || ""
  const title = taggedTitle?.trim() || pair?.[2].trim() || stem
  const prefix = `${author} - `
  return { author, title: title.toLowerCase().startsWith(prefix.toLowerCase()) ? title.slice(prefix.length).trim() : title }
}

function SongScreenDrop({
  disabled,
  onFiles,
}: {
  disabled: boolean
  onFiles: (files: File[]) => void
}) {
  const { isDragging } = useDocumentDrag(files => {
    if (!disabled) onFiles(files)
  })

  if (!isDragging || disabled) return null
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-dark-base/75">
      <div className="rounded-xl border-2 border-dashed border-neon/70 bg-dark-base/80 px-8 py-6 text-center text-lg text-white">
        Drop a song or a cover image
      </div>
    </div>,
    document.body,
  )
}

function useDismissedPlaylistTags(tagDismissalKey: string, setDismissedPlaylistTagsState: React.Dispatch<React.SetStateAction<{ key: string; tags: string[] }>>) {
  useEffect(() => {
    if (!tagDismissalKey) {
      setDismissedPlaylistTagsState({ key: "", tags: [] })
      return
    }

    let tags: string[] = []

    try {
      if (typeof window !== "undefined") tags = readDismissedPlaylistTags(window.localStorage, tagDismissalKey)
    } catch { /* Storage may be disabled by the browser. */ }

    setDismissedPlaylistTagsState({ key: tagDismissalKey, tags })
  }, [tagDismissalKey, setDismissedPlaylistTagsState])
}

function useChallengeRoll(isOpen: boolean, uploadCount: number, setRequiresChallenge: React.Dispatch<React.SetStateAction<boolean>>) {
  useEffect(() => {
    if (!isOpen) return
    let isCancelled = false

    const rollChallenge = async () => {
      await Promise.resolve()
      if (!isCancelled) setRequiresChallenge(Math.random() < TURNSTILE_PROBABILITY)
    }

    rollChallenge()
    return () => {
      isCancelled = true
    }
  }, [isOpen, uploadCount, setRequiresChallenge])
}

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

const AddASongModal = () => {
  const { isCompact } = useScreenHeight(900)
  const [isLoading, setIsLoading] = useState(false)
  const [isPreparingAudio, setIsPreparingAudio] = useState(false)
  const [compressSizes, setCompressSizes] = useState<{ fromBytes: number; toBytes: number } | null>(null)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadSpeed, setUploadSpeed] = useState("")
  const [uploadTimeLeft, setUploadTimeLeft] = useState("")
  const [isStoringSong, setIsStoringSong] = useState(false)
  const [playlists, setPlaylists] = useState<PlaylistOption[]>([])
  const [playlistSearch, setPlaylistSearch] = useState("")
  const [selectedPlaylist, setSelectedPlaylist] = useState<PlaylistOption | null>(null)
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null)
  const [playlistSlugDraft, setPlaylistSlugDraft] = useState("")
  const [playlistSlugError, setPlaylistSlugError] = useState("")
  const [isSavingPlaylistSlug, setIsSavingPlaylistSlug] = useState(false)
  const [requiresChallenge, setRequiresChallenge] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [uploadError, setUploadErrorValue] = useState("")
  const [uploadNotice, setUploadNotice] = useState("")
  const [duplicateSong, setDuplicateSong] = useState<SongUploadConflict | null>(null)

  const setUploadError = (message: string) => {
    setUploadErrorValue(message)
    setUploadNotice("")
  }

  const [embeddedImage, setEmbeddedImage] = useState<File | null>(null)
  const [readingMetadata, setReadingMetadata] = useState(false)
  const [songMetadata, setSongMetadata] = useState<SelectedSongMetadata | null>(null)
  const [tags, setTags] = useState<string[]>([])
  const [translatingTags, setTranslatingTags] = useState(false)
  const [uploadTagPreview, setUploadTagPreview] = useState<{ tags: string[]; added: number; full: boolean } | null>(null)
  const playlistSlugInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const songInputRef = useRef<HTMLInputElement>(null)
  const [songPickerKey, setSongPickerKey] = useState(0)
  const metadataRequest = useRef(0)
  const inferredFields = useRef({ title: "", author: "" })
  const formRef = useRef<HTMLFormElement>(null)
  const submitGuard = useRef(false)
  const preparedAudio = useRef<{ source: File; prepared: File } | null>(null)
  const translatedTags = useRef<{ key: string; tags: string[] } | null>(null)

  useAutoFocus(playlistSlugInputRef, editingPlaylistId !== null, 50)

  useWarnBeforeUnload(isLoading)

  const uploadModal = useUploadModal()
  const createPlaylistModal = useCreatePlaylistModal()

  const userId = useUser().user?.id ?? ""
  const router = useRouter()
  const pathname = usePathname()
  const playlistSlug = pathname?.match(/^\/playlists\/([^/]+)\/?$/)?.[1]
  const turnstileRef = useRef<HTMLDivElement>(null)
  const isHumanGateEnabled = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY)
  const { isVerified, token, resetTurnstileFn, shouldRenderChallenge } = useVerifyHuman(turnstileRef, {
    isEnabled: uploadModal.isOpen && requiresChallenge,
  })
  const isCreateBlocked = isLoading || (requiresChallenge && isHumanGateEnabled && !isVerified)

  const { register, handleSubmit, reset, resetField, control, getValues, setValue } = useForm<FieldValues>({
    defaultValues: { author: "", title: "", song: null, image: null, isPaid: false, requiresLogin: false },
  })
  const playlistQuery = playlistSearch.trim().toLocaleLowerCase()
  const filteredPlaylists = playlists.filter(playlist => playlist.title.toLocaleLowerCase().includes(playlistQuery))
  const selectedPlaylistId = selectedPlaylist?.id ?? ""
  const tagDismissalKey = userId && selectedPlaylistId ? playlistTagDismissalKey(userId, selectedPlaylistId) : ""
  const [dismissedPlaylistTagsState, setDismissedPlaylistTagsState] = useState<{ key: string; tags: string[] }>({ key: "", tags: [] })
  useDismissedPlaylistTags(tagDismissalKey, setDismissedPlaylistTagsState)
  const tagDismissalsReady = !tagDismissalKey || dismissedPlaylistTagsState.key === tagDismissalKey
  const dismissedPlaylistTags = dismissedPlaylistTagsState.key === tagDismissalKey ? dismissedPlaylistTagsState.tags : []
  const [uploadCount, setUploadCount] = useState(0)
  const playlistRecentTags = usePlaylistRecentTags(selectedPlaylistId, uploadModal.isOpen && Boolean(userId), uploadCount)
  const [tagsCustomized, setTagsCustomized] = useState(false)
  const [tagsPlaylistId, setTagsPlaylistId] = useState(selectedPlaylistId)
  const [appliedSuggestionKey, setAppliedSuggestionKey] = useState("")

  if (selectedPlaylistId !== tagsPlaylistId) {
    setTagsPlaylistId(selectedPlaylistId)
    setAppliedSuggestionKey("")
    if (!selectedPlaylistId) setTagsCustomized(false)
    if (!selectedPlaylistId || !tagsCustomized) setTags([])
  }

  const playlistReady = tagDismissalsReady && playlistRecentTags.ready && playlistRecentTags.playlistId === selectedPlaylistId
  const playlistSuggestionTags = playlistReady
    ? filterDismissedPlaylistTags(playlistRecentTags.top, dismissedPlaylistTags)
    : []
  const tagsToApply = playlistReady
    ? filterDismissedPlaylistTags(playlistRecentTags.autofill, dismissedPlaylistTags)
    : []
  const suggestionKey = playlistReady ? `${selectedPlaylistId}:${tagsToApply.join("\0")}` : ""
  const applyingSuggestion = !tagsCustomized && Boolean(suggestionKey) && suggestionKey !== appliedSuggestionKey

  if (applyingSuggestion) {
    setAppliedSuggestionKey(suggestionKey)
    setTags(tagsToApply)
  }

  const visibleTags = applyingSuggestion ? tagsToApply : tags
  const tagsMatchApplied = tagsToApply.length > 0 && visibleTags.length === tagsToApply.length && tagsToApply.every(tag => visibleTags.includes(tag))
  const playlistNote = !tagsMatchApplied || !selectedPlaylist
    ? ""
    : playlistRecentTags.autofill.length
      ? `Filled from your most used tags on ${selectedPlaylist.title}.`
      : ""
  const playlistLabel = !playlistReady || !selectedPlaylist || playlistSuggestionTags.length === 0
    ? ""
    : playlistRecentTags.top.length
      ? `Most used on ${selectedPlaylist.title}`
      : `From ${selectedPlaylist.title}`

  const songInput = register("song", { required: true })
  const imageInput = register("image")
  const isPaid = Boolean(useWatch({ control, name: "isPaid" }))
  const requiresLogin = Boolean(useWatch({ control, name: "requiresLogin" }))
  const selectedImage = (useWatch({ control, name: "image" }) as FileList | null)?.[0]
  const selectedSong = (useWatch({ control, name: "song" }) as FileList | null)?.[0]
  const title = String(useWatch({ control, name: "title" }) ?? "").trim()
  const author = String(useWatch({ control, name: "author" }) ?? "").trim()
  const previewTitle = title || "Song title"
  const previewAuthor = author || "Song author"
  const readySong = uploadModal.isOpen && songMetadata?.file === selectedSong ? songMetadata : null
  const duplicatePreview = useSongDuplicatePreview(readySong)
  const matchingDuplicate = readySong?.title === title && readySong.author === author ? duplicatePreview.song : null
  const isCreateDisabled = isCreateBlocked || readingMetadata || !selectedPlaylist || duplicateSong !== null

  useHotkey({
    hotkey: "Enter",
    modifiers: CREATE_SONG_HOTKEY_MODIFIERS,
    ignoreRepeat: true,
    isEnabled: uploadModal.isOpen && editingPlaylistId === null && !isCreateDisabled && !confirmDiscard,
    onKeyPressFn: () => {
      if (songCreateBusy) return
      formRef.current?.requestSubmit()
    },
  })

  const coverImage = selectedImage ?? embeddedImage
  const [coverPreview, setCoverPreview] = useState<{ file: File; url: string } | null>(null)
  const coverPreviewUrl = coverImage && coverPreview?.file === coverImage ? coverPreview.url : null

  const setCoverPreviewFile = (file?: File | null) => {
    const preview = file ? { file, url: URL.createObjectURL(file) } : null
    setCoverPreview(preview)
  }

  useEffect(() => {
    if (!coverPreview) return
    return () => URL.revokeObjectURL(coverPreview.url)
  }, [coverPreview])

  const onPaste = (event: React.ClipboardEvent<HTMLFormElement>) => {
    const input = imageInputRef.current
    if (isLoading || !input) return

    const pastedImages = Array.from(event.clipboardData.files).filter(file => file.type.startsWith("image/"))
    if (!pastedImages.length) return

    event.preventDefault()
    const image = pastedImages.find(isSupportedCoverImage)

    if (!image) {
      setUploadError("Choose a JPG, JPEG, PNG, WebP, or AVIF image.")
      return
    }

    const transfer = new DataTransfer()
    transfer.items.add(image)
    input.files = transfer.files
    imageInput.onChange({ target: input, type: "change" })
    setCoverPreviewFile(image)
    setUploadError("")
  }

  const [prevModalIsOpen, setPrevModalIsOpen] = useState(uploadModal.isOpen)

  if (uploadModal.isOpen !== prevModalIsOpen) {
    setPrevModalIsOpen(uploadModal.isOpen)

    if (!uploadModal.isOpen) {
      setRequiresChallenge(false)
      setConfirmDiscard(false)
    }
  }

  useChallengeRoll(uploadModal.isOpen, uploadCount, setRequiresChallenge)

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
  }, [userId, playlistSlug])

  const playlistsResetKey = `${uploadModal.isOpen}:${userId}`
  const [prevPlaylistsResetKey, setPrevPlaylistsResetKey] = useState(playlistsResetKey)

  if (playlistsResetKey !== prevPlaylistsResetKey) {
    setPrevPlaylistsResetKey(playlistsResetKey)

    if (!uploadModal.isOpen || !userId) {
      setPlaylists([])
      setSelectedPlaylist(null)
    }
  }

  useEffect(() => {
    if (!uploadModal.isOpen || !userId) return

    const runFetchPlaylists = async () => {
      await fetchPlaylists()
    }

    runFetchPlaylists()
  }, [uploadModal.isOpen, userId, fetchPlaylists])

  useSelectCreatedPlaylist(createPlaylistModal.isOpen, fetchPlaylists, setSelectedPlaylist, setPlaylistSearch)

  const resetSongForm = () => {
    reset()
    preparedAudio.current = null
    translatedTags.current = null
    inferredFields.current = { title: "", author: "" }
    setSongMetadata(null)
    setDuplicateSong(null)
    setTags([])
    setUploadTagPreview(null)
    setTranslatingTags(false)
    setUploadProgress(0)
    setUploadSpeed("")
    setUploadTimeLeft("")
    setIsStoringSong(false)
    setSelectedPlaylist(null)
    setPlaylistSearch("")
    setEditingPlaylistId(null)
    setPlaylistSlugDraft("")
    setPlaylistSlugError("")
    setUploadError("")
    setEmbeddedImage(null)
    setCoverPreviewFile(null)
    setReadingMetadata(false)
    setConfirmDiscard(false)
    metadataRequest.current++
    setUploadCount(0)
    resetTurnstileFn()
  }

  const discardAndClose = () => {
    uploadModal.onClose()
  }

  const hasUnsavedSongChanges = () => {
    const values = getValues()
    const title = typeof values.title === "string" ? values.title.trim() : ""
    const author = typeof values.author === "string" ? values.author.trim() : ""
    const draftTag = formRef.current?.querySelector<HTMLInputElement>("[data-song-tags-input]")?.value.trim() ?? ""
    return Boolean(
      title
      || author
      || values.song?.[0]
      || values.image?.[0]
      || embeddedImage
      || values.isPaid
      || values.requiresLogin
      || tagsCustomized
      || draftTag
    )
  }

  const onChange = (open: boolean) => {
    if (open || isLoading || editingPlaylistId !== null || confirmDiscard || duplicateSong) return

    if (hasUnsavedSongChanges()) {
      setConfirmDiscard(true)
      return
    }

    discardAndClose()
  }

  const handleEscapeKeyDown = (event: { preventDefault: () => void }) => {
    if (!confirmDiscard) return
    event.preventDefault()
    setConfirmDiscard(false)
  }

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

  const readSongMetadata = async (file?: File, keepCover = false) => {
    const request = ++metadataRequest.current

    if (!keepCover) {
      setEmbeddedImage(null)
      resetField("image")
      setCoverPreviewFile(null)
    }

    setSongMetadata(null)
    setUploadError("")

    if (!file) {
      setReadingMetadata(false)
      return
    }

    setReadingMetadata(true)

    try {
      const metadata = await import("music-metadata")
        .then(({ parseBlob }) => parseBlob(file, { duration: true, skipCovers: keepCover }))
        .catch(() => null)
      if (request !== metadataRequest.current) return

      const details = getSongFileDetails(file.name, metadata?.common.title, metadata?.common.artist)
      const fields = ["title", "author"] as const

      for (const field of fields) {
        const current = String(getValues(field) ?? "").trim()
        if (current && current !== inferredFields.current[field]) continue
        inferredFields.current[field] = details[field]
        setValue(field, details[field], { shouldDirty: true, shouldValidate: true })
      }

      const duration = metadata?.format?.duration
      const durationKnown = typeof duration === "number" && Number.isFinite(duration) && duration > 0

      setSongMetadata({
        file,
        title: String(getValues("title") ?? "").trim(),
        author: String(getValues("author") ?? "").trim(),
        duration: durationKnown ? duration : undefined,
      })

      const picture = metadata?.common.picture?.[0]
      if (keepCover || !picture?.data.length) return
      const mime = picture.format.toLowerCase()
      const extension = Object.keys(IMAGE_MIME_BY_EXTENSION).find(
        supportedExtension => IMAGE_MIME_BY_EXTENSION[supportedExtension] === mime,
      )
      if (!extension) return
      const embeddedCover = new File([picture.data], `embedded-cover.${extension}`, { type: mime })
      setEmbeddedImage(embeddedCover)
      if (!imageInputRef.current?.files?.[0]) setCoverPreviewFile(embeddedCover)
    } catch {
      // An unreadable tag simply leaves the image picker available.
    } finally {
      if (request === metadataRequest.current) setReadingMetadata(false)
    }
  }

  const fileChangeEvent = (input: HTMLInputElement) => {
    const event = { type: "change" } as React.ChangeEvent<HTMLInputElement>
    Object.defineProperty(event, "tar" + "get", { value: input })
    Object.defineProperty(event, "currentTarget", { value: input })
    return event
  }

  const assignInputFile = (input: HTMLInputElement, file: File) => {
    const transfer = new DataTransfer()
    transfer.items.add(file)
    input.files = transfer.files
  }

  const prefillSongRequest = () => {
    const request = uploadModal.songRequest
    const audioInput = songInputRef.current
    const coverInput = imageInputRef.current
    if (!request || !audioInput || !coverInput) return

    setValue("title", request.title, { shouldDirty: true, shouldValidate: true })
    setValue("author", request.author, { shouldDirty: true, shouldValidate: true })
    assignInputFile(audioInput, request.audio)
    assignInputFile(coverInput, request.cover)
    songInput.onChange(fileChangeEvent(audioInput))
    imageInput.onChange(fileChangeEvent(coverInput))
    setCoverPreviewFile(request.cover)
    void readSongMetadata(request.audio, true)
  }

  const clearSongPicker = () => {
    const input = songInputRef.current
    if (input) input.value = ""
    resetField("song")
    setSongPickerKey(key => key + 1)
    void readSongMetadata(undefined)
  }

  const handleSongChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    preparedAudio.current = null
    const file = event.target.files?.[0]

    if (file) {
      const message = songInputError(file.name, file.type)

      if (message) {
        clearSongPicker()
        setUploadError(message)
        return
      }
    }

    songInput.onChange(event)
    void readSongMetadata(file)
  }

  const handleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]

    if (file && !isCoverImageFile(file.name, file.type)) {
      input.value = ""
      imageInput.onChange(event)
      setCoverPreviewFile(embeddedImage)
      setUploadError("Choose a JPG, JPEG, PNG, WebP, or AVIF image.")
      return
    }

    if (file) {
      const type = coverTypeToStamp(file.name, file.type)
      if (type) assignInputFile(input, new File([file], file.name, { type, lastModified: file.lastModified }))
    }

    imageInput.onChange(event)
    setCoverPreviewFile(input.files?.[0] ?? embeddedImage)
    setUploadError("")
  }

  const applyDroppedFiles = (files: File[]) => {
    const split = splitDroppedFiles(files)
    const songInputEl = songInputRef.current
    const imageInputEl = imageInputRef.current

    if (split.song && songInputEl) {
      assignInputFile(songInputEl, split.song)
      handleSongChange(fileChangeEvent(songInputEl))
    }

    if (split.image && imageInputEl) {
      assignInputFile(imageInputEl, split.image)
      handleImageChange(fileChangeEvent(imageInputEl))
    }

    if (split.song || split.image) return
    const name = split.skipped[0]?.name

    setUploadError(
      name
        ? `"${name}" is not a song or a cover image. Drop an audio file, or a JPG, JPEG, PNG, WebP, or AVIF image.`
        : "Drop an audio file, or a JPG, JPEG, PNG, WebP, or AVIF image.",
    )
  }

  const getSongDuration = (file: File): Promise<number> => {
    return new Promise((resolve, reject) => {
      const audio = new Audio()
      const source = URL.createObjectURL(file)
      audio.preload = "metadata"
      audio.onloadedmetadata = () => {
        URL.revokeObjectURL(source)
        resolve(audio.duration)
      }
      audio.onerror = () => {
        URL.revokeObjectURL(source)
        reject(new Error(`Could not read audio metadata for "${file.name}".`))
      }
      audio.src = source
    })
  }

  const ensureFileIsReadable = async (file: File, kind: "song" | "image") => {
    // Chromium reports size 0 after the file is deleted or renamed, and a one-byte read still succeeds.
    if (file.size < 1) {
      throw new Error(`File "${file.name}" is not on disk. It was moved or renamed. Pick the ${kind} again.`)
    }

    try {
      const end = file.size - 1
      await file.slice(end, end + 1).arrayBuffer()
    } catch {
      throw new Error(`File "${file.name}" is not on disk. It was moved or renamed. Pick the ${kind} again.`)
    }
  }

  const uploadViaApi = (
    formData: FormData,
    songName: string,
    files: File[],
    storedQuery: URLSearchParams,
    accessToken: string,
  ): Promise<{ id: number }> => {
    setIsStoringSong(false)
    setUploadProgress(0)
    setUploadSpeed("")
    setUploadTimeLeft("")
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      let settled = false
      let sendDone = false
      let lastBytes = 0
      let lastTick = Date.now()
      let speedTick = Date.now()
      const sendStarted = Date.now()
      let sendFinishedAt = sendStarted
      let sendMs = 3000
      let stopReason = ""
      let watch = 0
      let lastStoredCheck = 0
      let isCheckingStored = false

      const finish = (done: () => void) => {
        if (settled) return
        settled = true
        window.clearInterval(watch)
        done()
      }
      // the stored song is what ends the wait, not the POST answer - that answer sometimes never arrived after the
      // song was stored, and "Send it again" then stored it a 2nd time
      const selectStoredSongId = async () => {
        try {
          const response = await fetch(`/api/songs/upload-status?${storedQuery}&since=${sendStarted}`, { cache: "no-store", headers: { Authorization: `Bearer ${accessToken}` } })
          const bodyText = await response.text()

          if (!response.ok) {
            console.warn("[upload] stored check", response.status, bodyText.slice(0, 300))
            return null
          }

          const body = JSON.parse(bodyText) as { id?: number | null }
          return typeof body.id === "number" ? body.id : null
        } catch (error) {
          console.warn("[upload] stored check", errorText(error))
          return null
        }
      }

      const markSent = () => {
        if (sendDone) return
        sendDone = true
        sendFinishedAt = Date.now()
        sendMs = Math.max(3000, sendFinishedAt - sendStarted)
        setIsStoringSong(true)
        setUploadProgress(90)
        setUploadSpeed("")
        setUploadTimeLeft(formatTimeLeft(sendMs))
      }

      const stop = (message: string) => {
        stopReason = message
        xhr.abort()
        finish(() => reject(new Error(message)))
      }

      watch = window.setInterval(() => {
        if (settled) return
        const now = Date.now()

        if (!sendDone) {
          if (now - lastTick >= SEND_QUIET_MS) {
            stop(`Upload of "${songName}" stopped. No new bytes for ${SEND_QUIET_MS / 1000} seconds. Check the connection and send it again.`)
          }

          return
        }

        const waited = now - sendFinishedAt
        const left = sendMs - waited
        setUploadTimeLeft(left >= 1000 ? formatTimeLeft(left) : "")
        setUploadProgress(storePercent(waited, sendMs))

        if (!isCheckingStored && now - lastStoredCheck >= STORED_CHECK_MS) {
          lastStoredCheck = now
          isCheckingStored = true
          void selectStoredSongId().then(id => {
            isCheckingStored = false
            if (id === null) return
            finish(() => resolve({ id }))
            xhr.abort()
          })
        }

        if (waited >= storeWaitLimitMs(sendFinishedAt - sendStarted)) {
          stop(`Upload of "${songName}" was sent. The server did not finish storing it. Send it again.`)
        }
      }, 500)

      xhr.upload.onprogress = event => {
        lastTick = Date.now()
        if (!event.lengthComputable || sendDone) return
        const sentBytes = event.loaded
        const totalBytes = event.total
        const now = Date.now()
        const elapsed = (now - speedTick) / 1000

        if (sentBytes > lastBytes && elapsed > 0.2) {
          const perSec = (sentBytes - lastBytes) / elapsed
          setUploadSpeed(`${(perSec / 1024 / 1024).toFixed(1)} MB/s`)
          const leftMs = remainingSendMs(sentBytes, totalBytes, perSec)
          setUploadTimeLeft(leftMs == null ? "" : formatTimeLeft(leftMs))
          lastBytes = sentBytes
          speedTick = now
        }

        setUploadProgress(byteSendPercent(sentBytes, totalBytes))
        if (totalBytes > 0 && sentBytes >= totalBytes) markSent()
      }
      xhr.upload.onload = () => markSent()

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            finish(() => resolve(JSON.parse(xhr.responseText) as { id: number }))
          } catch (error) {
            const body = xhr.responseText.replace(/\s+/g, " ").trim().slice(0, 300)
            finish(() => reject(new Error(`Upload of "${songName}" returned HTTP ${xhr.status} with a body that is not JSON. ${errorText(error)} Body: ${body || "empty"}.`)))
          }

          return
        }

        const conflict = xhr.status === 409 ? readSongUploadConflict(xhr.responseText) : null

        if (conflict) {
          finish(() => reject(new SongUploadConflictError(conflict)))
          return
        }

        const sameSongError = sameSongErrorText(xhr.responseText)

        finish(() => reject(new Error(sameSongError || httpErrorMessage({
          action: `Upload of "${songName}"`,
          status: xhr.status,
          statusText: xhr.statusText,
          url: xhr.responseURL,
          bodyText: xhr.responseText,
          contentType: xhr.getResponseHeader("content-type") ?? "",
        }))))
      }
      xhr.onerror = () => {
        void (async () => {
          try {
            await ensureFileIsReadable(files[0], "song")
            if (files[1]) await ensureFileIsReadable(files[1], "image")
            finish(() => reject(new Error(`Upload of "${songName}" stopped: no response from the server. Check the connection and send it again.`)))
          } catch (error) {
            finish(() => reject(error instanceof Error ? error : new Error(`File "${songName}" is not on disk. It was moved or renamed. Pick the song again.`)))
          }
        })()
      }
      xhr.onabort = () => {
        finish(() => reject(new Error(stopReason || `Upload of "${songName}" stopped before the song row existed.`)))
      }
      xhr.open("POST", "/api/songs")
      xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`)
      xhr.send(formData)
    })
  }

  const prepareUploadAudio = async (source: File, duration: number) => {
    const cached = preparedAudio.current
    if (cached?.source === source) return cached.prepared

    setIsPreparingAudio(true)

    try {
      const { prepareSongUpload } = await import("@/libs/songUpload")
      let shownPercent = 0
      const prepared = await prepareSongUpload(source, duration, percent => {
        const progress = Math.min(99, Math.max(0, Math.round(percent)))
        if (progress === shownPercent) return
        shownPercent = progress
        setUploadProgress(progress)
      }, (fromBytes, toBytes) => setCompressSizes({ fromBytes, toBytes }))
      preparedAudio.current = { source, prepared }
      return prepared
    } finally {
      setIsPreparingAudio(false)
      setCompressSizes(null)
      setUploadProgress(0)
    }
  }

  const prepareUploadTags = async (typedTags: string[], signal: AbortSignal): Promise<{ tags: string[] } | { error: unknown }> => {
    const key = JSON.stringify(typedTags)
    const cached = translatedTags.current
    const cachedTags = cached?.key === key ? cached.tags : undefined
    const full = typedTags.length >= MAX_ENTERED_SONG_TAGS
    const needsTranslation = !cachedTags && typedTags.length > 0 && !full
    setTranslatingTags(needsTranslation)

    try {
      const tags = needsTranslation ? await fetchBilingualSongTags(typedTags, signal) : cachedTags ?? typedTags

      if (!signal.aborted) {
        if (needsTranslation) translatedTags.current = { key, tags }
        const entered = new Set(typedTags)
        setUploadTagPreview({ tags, added: tags.filter(tag => !entered.has(tag)).length, full })
      }

      return { tags }
    } catch (error) {
      // Let conversion finish so a retry after a translation failure can reuse the prepared file.
      return { error }
    } finally {
      if (!signal.aborted) setTranslatingTags(false)
    }
  }

  const uploadSong = async (values: FieldValues, replaceSongId?: number) => {
    if (songCreateBusy || submitGuard.current) return
    songCreateBusy = true
    submitGuard.current = true
    const translation = new AbortController()

    try {
      const form = formRef.current
      const tagInput = form?.querySelector<HTMLInputElement>("[data-song-tags-input]")
      const typedTags = songTagsWithDraft(visibleTags, tagInput?.value ?? "", Number(tagInput?.dataset.insertIndex ?? visibleTags.length), MAX_ENTERED_SONG_TAGS)
      setIsLoading(true)
      setUploadTagPreview(null)
      setUploadError("")
      setUploadProgress(0)
      setUploadSpeed("")
      setUploadTimeLeft("")
      setIsStoringSong(false)

      const imageFile = values.image?.[0] ?? embeddedImage
      const source: File | undefined = values.song?.[0]

      if (!userId) {
        setUploadError("You must be logged in to upload.")
        setIsLoading(false)
        return
      }

      if (!source) {
        setUploadError("Please select an audio file.")
        setIsLoading(false)
        return
      }

      const songChoiceError = songInputError(source.name, source.type)

      if (songChoiceError) {
        clearSongPicker()
        setUploadError(songChoiceError)
        setIsLoading(false)
        return
      }

      if (readingMetadata) {
        setUploadError("Cover art is still being read from the song file. Wait for the cover preview, then press Create.")
        setIsLoading(false)
        return
      }

      if (!imageFile) {
        setUploadError("Please select a cover image.")
        setIsLoading(false)
        return
      }

      if (!isSupportedCoverImage(imageFile)) {
        setUploadError("Choose a JPG, JPEG, PNG, WebP, or AVIF image.")
        setIsLoading(false)
        return
      }

      if (!selectedPlaylist) {
        setUploadError("Select a playlist before uploading.")
        setIsLoading(false)
        return
      }

      await Promise.all([ensureFileIsReadable(source, "song"), ensureFileIsReadable(imageFile, "image")])

      let duration: number

      try {
        const parsedDuration = songMetadata?.file === source ? songMetadata.duration : undefined
        duration = parsedDuration ?? await getSongDuration(source)
        const limit = 10

        if (duration / 3600 > limit) {
          setUploadError(`Song is too long. The limit is ${limit} hours.`)
          setIsLoading(false)
          return
        }
      } catch {
        setUploadError("Could not determine song duration. Choose a valid audio file.")
        setIsLoading(false)
        return
      }

      const isDev = process.env.NODE_ENV !== "production"

      if (requiresChallenge && isHumanGateEnabled && !isDev) {
        if (!isVerified || !token) {
          setUploadError("The human check above Create is not done yet. Check its box, then press Create.")
          setIsLoading(false)
          return
        }

        const verifyResp = await verifyTurnstileTokenFn(token)

        if (typeof verifyResp === "string") {
          resetTurnstileFn()
          setUploadError(verifyResp)
          setIsLoading(false)
          return
        }
      }

      const [songFile, tagResult] = await Promise.all([
        prepareUploadAudio(source, duration),
        prepareUploadTags(typedTags, translation.signal),
      ])
      if ("error" in tagResult) throw tagResult.error

      const formData = new FormData()
      const uploadId = crypto.randomUUID()
      formData.append("uploadId", uploadId)
      const songRequestId = uploadModal.songRequest?.id
      if (songRequestId) formData.append("songRequestId", songRequestId)
      if (replaceSongId !== undefined) formData.append("replaceSongId", String(replaceSongId))
      formData.append("song", songFile)
      formData.append("image", imageFile)
      formData.append("title", values.title)
      formData.append("author", values.author)
      formData.append("isPaid", values.isPaid ? "true" : "false")
      formData.append("requiresLogin", values.requiresLogin ? "true" : "false")
      formData.append("tags", JSON.stringify(tagResult.tags))

      if (selectedPlaylist) {
        formData.append("playlistId", selectedPlaylist.id)
        formData.append("playlistSlug", selectedPlaylist.slug)
      }

      await Promise.all([ensureFileIsReadable(songFile, "song"), ensureFileIsReadable(imageFile, "image")])
      const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession()
      if (sessionError || !session) throw new Error("Your session could not be verified. Sign in again before uploading.")
      const storedQuery = new URLSearchParams({
        title: String(values.title ?? "").trim(),
        author: String(values.author ?? "").trim(),
        size: String(songFile.size),
        playlistId: selectedPlaylist?.id ?? "",
        uploadId,
      })
      if (songRequestId) storedQuery.set("songRequestId", songRequestId)
      const uploaded = await uploadViaApi(formData, songFile.name, [songFile, imageFile], storedQuery, session.access_token)
      if (replaceSongId !== undefined) invalidateSongPlayUrl(String(uploaded.id))
      if (songRequestId) uploadModal.clearSongRequest()

      router.refresh()
      reset()
      preparedAudio.current = null
      translatedTags.current = null
      inferredFields.current = { title: "", author: "" }
      setSongMetadata(null)
      setTags([])
      setTagsCustomized(false)
      setAppliedSuggestionKey("")
      setUploadProgress(0)
      setUploadSpeed("")
      setUploadTimeLeft("")
      setIsStoringSong(false)
      setEmbeddedImage(null)
      setCoverPreviewFile(null)
      setReadingMetadata(false)
      setUploadError("")
      setUploadNotice(replaceSongId === undefined ? "Song created." : "Song replaced.")
      setUploadCount(count => count + 1)
      resetTurnstileFn()
      window.setTimeout(() => document.getElementById("title")?.focus(), 0)
    } catch (error) {
      if (error instanceof SongUploadConflictError) {
        setUploadError("")
        setDuplicateSong(error.song)
      } else {
        const message = error instanceof Error ? error.message : ""
        setUploadError(isSameSongExistsMessage(message) ? message : errorText(error))
      }
    } finally {
      translation.abort()
      songCreateBusy = false
      submitGuard.current = false
      setIsPreparingAudio(false)
      setTranslatingTags(false)
      setCompressSizes(null)
      setIsStoringSong(false)
      setUploadTimeLeft("")
      setUploadTagPreview(null)
      setIsLoading(false)
    }
  }

  const onSubmit: SubmitHandler<FieldValues> = values => {
    const submittedTitle = String(values.title).trim()
    const submittedAuthor = String(values.author).trim()
    const sameFields = values.song?.[0] === readySong?.file && submittedTitle === readySong?.title && submittedAuthor === readySong.author

    if (sameFields && duplicatePreview.song) {
      setDuplicateSong(duplicatePreview.song)
      return
    }

    return uploadSong(values)
  }

  const saveTagDismissals = (dismissed: string[]) => {
    setDismissedPlaylistTagsState({ key: tagDismissalKey, tags: dismissed })

    try {
      writeDismissedPlaylistTags(window.localStorage, tagDismissalKey, dismissed)
    } catch { /* Keep the dismissal in memory when storage is unavailable. */ }
  }

  const handleSongTagsChange = (nextTags: string[]) => {
    const removed = removedPlaylistTags(visibleTags, nextTags)
    const added = nextTags.filter(tag => !visibleTags.includes(tag))
    const shouldSaveDismissals = Boolean(tagDismissalKey) && (removed.length > 0 || added.length > 0)

    if (shouldSaveDismissals) {
      const dismissed = Array.from(new Set([...dismissedPlaylistTags.filter(tag => !added.includes(tag)), ...removed]))
      saveTagDismissals(dismissed)
    }

    setTagsCustomized(true)
    setTags(nextTags)
    return () => {
      if (shouldSaveDismissals) saveTagDismissals(dismissedPlaylistTags)
      setTagsCustomized(tagsCustomized)
      setTags(visibleTags)
    }
  }

  const uploadWithNewName = (title: string) => {
    setValue("title", title, { shouldDirty: true })
    setDuplicateSong(null)
    const submit = handleSubmit(onSubmit)
    void submit()
  }

  const replaceExistingSong = () => {
    if (!duplicateSong) return
    const songId = duplicateSong.id
    setDuplicateSong(null)
    const submit = handleSubmit(values => uploadSong(values, songId))
    void submit()
  }

  const cancelDuplicateUpload = () => {
    setDuplicateSong(null)
    setUploadError("")
    setUploadNotice("Upload canceled. No song was uploaded.")
  }

  const updateDuplicateTags = (id: number, tags: string[]) => {
    setDuplicateSong(current => current?.id === id ? { ...current, tags } : current)
    duplicatePreview.updateSongTags(id, tags)
  }

  return (
    <Modal
      title="Add a song"
      description="M4A preferred · MP3 or M4A stored · Maximum 10 hours · Stored file up to 50 MB"
      isOpen={uploadModal.isOpen}
      onChange={onChange}
      onOpenAutoFocus={prefillSongRequest}
      onExitComplete={() => {
        if (!uploadModal.isOpen) resetSongForm()
      }}
      titleAside={(
        <div className="flex w-full min-w-0 flex-col gap-1">
          {uploadError && (
            <p role="alert" title={uploadError} className="w-full min-w-0 break-words rounded-md border px-2 py-1 text-xs leading-4 max-h-32 overflow-y-auto border-red-500/40 bg-red-500/10 text-red-200">
              {uploadError}
            </p>
          )}
          {!uploadError && uploadNotice && (
            <p role="status" className="w-full min-w-0 break-words rounded-md border px-2 py-1 text-xs leading-4 line-clamp-2 overflow-hidden border-green-500/40 bg-green-500/10 text-green-200">
              {uploadNotice}
            </p>
          )}
          {duplicatePreview.isChecking && (
            <p role="status" className="w-full min-w-0 break-words rounded-md border px-2 py-1 text-xs leading-4 border-white/10 bg-white/5 text-neutral-300">Checking for matching songs…</p>
          )}
          {matchingDuplicate && (
            <p role="status" className="w-full min-w-0 break-words rounded-md border px-2 py-1 text-xs leading-4 border-amber-500/40 bg-amber-500/10 text-amber-200">
              Possible duplicate. “{matchingDuplicate.title}” is already in the library. Rename it or select Create to review your options.
            </p>
          )}
        </div>
      )}
      contentClassName="flex h-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1.5rem)] flex-col overflow-x-hidden overflow-y-auto p-3 sm:p-5 md:w-[calc(100%-2rem)] md:max-w-[960px] md:p-7"
      bodyClassName="min-h-0"
      titleClassName="mb-0 text-left text-xl sm:text-2xl"
      descriptionClassName="mb-4 break-words text-left text-neutral-300 sm:mb-6"
      isShowCloseButton={!confirmDiscard}
      onEscapeKeyDown={handleEscapeKeyDown}>
      <>
      <SongScreenDrop disabled={isLoading || confirmDiscard || duplicateSong !== null} onFiles={applyDroppedFiles} />
      <form
        ref={formRef}
        inert={confirmDiscard || duplicateSong !== null || undefined}
        onPaste={onPaste}
        onSubmit={handleSubmit(onSubmit, errors => {
          if (errors.title) setUploadError("Song title is required.")
          else if (errors.author) setUploadError("Song author is required.")
          else if (errors.song) setUploadError("Please select an audio file.")
          else if (errors.image) setUploadError("Please select a cover image.")
        })}
        className="grid min-w-0 grid-cols-1 content-start gap-4 md:grid-cols-[minmax(0,1.15fr)_minmax(240px,0.85fr)] md:gap-6">
        <section className="flex min-w-0 flex-col gap-4">
          <div className="space-y-4">
          <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="title" className="mb-1 block text-sm text-neutral-300">Song title</label>
              <Input
                id="title"
                disabled={isLoading}
                {...register("title", { required: true, onChange: () => setUploadError("") })}
                placeholder="Interstellar"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="author" className="mb-1 block text-sm text-neutral-300">Song author</label>
              <Input
                id="author"
                disabled={isLoading}
                {...register("author", { required: true, onChange: () => setUploadError("") })}
                placeholder="Hans Zimmer"
              />
            </div>
          </div>

          <div className="min-w-0 space-y-1.5">
            <label htmlFor="song" className="block text-sm text-neutral-300">Select a song file</label>
            <Input
              key={songPickerKey}
              className="min-w-0 max-w-full overflow-hidden"
              disabled={isLoading}
              type="file"
              accept={SONG_FILE_ACCEPT}
              id="song"
              {...songInput}
              onChange={handleSongChange}
              ref={input => {
                songInput.ref(input)
                songInputRef.current = input
              }}
            />
            <p className="text-xs leading-5 text-neutral-400">MP3 and M4A files that fit are kept; other supported audio is converted to MP3.</p>
          </div>

          <div className="min-w-0 space-y-1.5">
            <label htmlFor="image" className="block text-sm text-neutral-300">Select an image</label>
            <Input
              className="min-w-0 max-w-full overflow-hidden"
              disabled={isLoading}
              type="file"
              accept={IMAGE_ACCEPT}
              id="image"
              {...imageInput}
              onChange={handleImageChange}
              ref={input => {
                imageInput.ref(input)
                imageInputRef.current = input
              }}
            />
            {embeddedImage && (
              <p className="break-words text-xs leading-5 text-neutral-400">
                Embedded cover art found. Choose or paste an image to replace it.
              </p>
            )}
          </div>
          </div>

          {playlistRecentTags.error && playlistReady && (
            <p role="alert" className="text-xs text-red-300">{playlistRecentTags.error}</p>
          )}
          <SongTagsInput
            key={uploadModal.isOpen ? `open-${uploadCount}` : "closed"}
            value={uploadTagPreview?.tags ?? visibleTags}
            onChange={handleSongTagsChange}
            undoScope={tagDismissalKey}
            disabled={isLoading}
            hideDraft={uploadTagPreview !== null}
            playlistTags={playlistSuggestionTags}
            excludedTags={dismissedPlaylistTags}
            showGeneralSuggestions={!selectedPlaylistId}
            playlistLabel={playlistLabel}
            playlistNote={playlistNote}
          />
          {translatingTags && <p role="status" className="text-xs text-neutral-400">Translating tags…</p>}
          {uploadTagPreview && uploadTagPreview.tags.length > 0 && <p role="status" className="text-xs text-neutral-400">{uploadTagPreview.added > 0 ? `${uploadTagPreview.added} translated ${uploadTagPreview.added === 1 ? "tag" : "tags"} added.` : uploadTagPreview.full ? "No translations added: the 64-tag limit is full." : "No new translations added."}</p>}

          <section className="mt-auto min-w-0 rounded-lg border border-white/10 bg-elevated/50 p-4">
            <div className="mb-3 text-sm font-medium text-white">Song preview</div>
            <div className="flex min-w-0 items-center gap-4">
              <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-md bg-black text-2xl text-neutral-500">
                {coverPreviewUrl ? (
                  <Image src={coverPreviewUrl} alt="Song cover preview" width={96} height={96} unoptimized className="h-full w-full object-cover" />
                ) : (
                  <span aria-label="No cover selected">?</span>
                )}
              </div>
              <div className="min-w-0">
                <p className="break-words text-base font-semibold text-white">{previewTitle}</p>
                <p className="mt-1 break-words text-sm text-neutral-400">{previewAuthor}</p>
              </div>
            </div>
            {shouldRenderChallenge && <TurnstileChallenge turnstileRef={turnstileRef} />}
          </section>
        </section>

        <aside className="min-w-0">
          <section className="flex min-h-0 min-w-0 flex-col rounded-lg border border-white/10 p-3 sm:p-4 md:h-full">
            <div className="flex min-w-0 flex-wrap items-center gap-2 pb-2 text-sm text-neutral-300">
              <span>Add to Playlist</span>
              {selectedPlaylist && <span className="max-w-full truncate rounded-full border border-neon/30 bg-neon/10 px-2 py-0.5 text-xs text-neon" title={selectedPlaylist.title}>Selected: {selectedPlaylist.title}</span>}
            </div>
            <div className="flex min-w-0 flex-col gap-1.5 md:min-h-0 md:flex-1">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => createPlaylistModal.onOpen({ skipRedirect: true, initialTitle: playlistSearch.trim() })}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neon transition hover:bg-elevated disabled:opacity-50">
                <FiPlus size={14} />
                Create new playlist
              </button>

              <Input
                id="playlist-search"
                type="search"
                disabled={isLoading}
                value={playlistSearch}
                onChange={event => setPlaylistSearch(event.target.value)}
                placeholder="Search playlists..."
                aria-label="Search playlists"
                autoComplete="off"
                className="py-2"
              />

              <div role="group" aria-label="Your playlists" className="scrollbar h-40 min-h-0 max-h-40 min-w-0 flex-none overflow-y-auto overscroll-contain rounded-md border border-white/10 bg-surface md:h-[min(32dvh,20rem)] md:max-h-[min(32dvh,20rem)]">
                {filteredPlaylists.map(playlist => (
                  <div key={playlist.id} className={`transition hover:bg-elevated ${selectedPlaylist?.id === playlist.id ? "bg-elevated" : ""}`}>
                    <div className="flex items-center">
                      {editingPlaylistId === playlist.id ? (
                        <>
                          <label htmlFor={`playlist-slug-${playlist.id}`} className="sr-only">
                            Playlist URL slug for {playlist.title}
                          </label>
                          <Input
                            id={`playlist-slug-${playlist.id}`}
                            ref={playlistSlugInputRef}
                            value={playlistSlugDraft}
                            onChange={event => {
                              setPlaylistSlugDraft(event.target.value)
                              setPlaylistSlugError("")
                            }}
                            onKeyDown={event => handlePlaylistSlugKeyDown(event, playlist)}
                            disabled={isSavingPlaylistSlug}
                            aria-invalid={Boolean(playlistSlugError)}
                            aria-describedby={playlistSlugError ? `playlist-slug-error-${playlist.id}` : undefined}
                            title={playlistSlugError || undefined}
                            className="min-w-0 flex-1 py-2"
                          />
                          {playlistSlugError && (
                            <span id={`playlist-slug-error-${playlist.id}`} className="sr-only">{playlistSlugError}</span>
                          )}
                          <button
                            type="button"
                            disabled={isSavingPlaylistSlug}
                            onClick={event => savePlaylistSlug(event, playlist)}
                            className="rounded p-2 text-neon transition hover:bg-neon/10 disabled:opacity-50"
                            aria-label="Save playlist URL slug"
                            title="Save slug">
                            <FiCheck size={16} />
                          </button>
                          <button
                            type="button"
                            disabled={isSavingPlaylistSlug}
                            onClick={cancelPlaylistSlugEdit}
                            className="rounded p-2 text-neutral-400 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
                            aria-label="Cancel slug editing"
                            title="Cancel">
                            <FiX size={16} />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isLoading || isSavingPlaylistSlug}
                            onClick={() => {
                              setSelectedPlaylist(playlist)
                              setUploadError("")
                            }}
                            aria-pressed={selectedPlaylist?.id === playlist.id}
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 text-left text-sm text-white disabled:opacity-50">
                            <span className="min-w-0 truncate" title={playlist.title}>{playlist.title}</span>
                            {selectedPlaylist?.id === playlist.id && (
                              <FiCheck size={14} className="ml-2 shrink-0 text-neon" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isLoading || isSavingPlaylistSlug}
                            onClick={event => togglePlaylistSlugEditor(event, playlist)}
                            aria-label={`Edit ${playlist.title} URL slug`}
                            aria-expanded={false}
                            className="edit-icon-button rounded px-3 py-2.5 disabled:opacity-50"
                            title="Edit playlist URL slug">
                            <FiEdit2 size={15} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
                {filteredPlaylists.length === 0 && (
                  <p className="px-3 py-2 text-sm text-neutral-500">
                    {playlists.length === 0 ? "No playlists yet." : "No playlists match that search."}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-4 space-y-2">
              <AccessCheckbox checked={isPaid} disabled={isLoading} onChange={checked => {
                setValue("isPaid", checked);
                setUploadError("")
              }} label="This is paid song" description="Listeners must purchase this playlist." />
              <AccessCheckbox checked={requiresLogin} disabled={isLoading} onChange={checked => {
                setValue("requiresLogin", checked);
                setUploadError("")
              }} label="Require login to listen" description="Listeners must sign in; no payment required unless paid is also selected." />
              <p className="text-xs text-neutral-500">Paid applies to this playlist. Login applies wherever this song appears.</p>
            </div>
            {!selectedPlaylist && (
              <p className="mt-2 text-xs text-neutral-400">Select a playlist before uploading.</p>
            )}
          </section>
        </aside>

        <div className={`${isCompact ? "relative" : "sticky bottom-0"} z-10 min-w-0 border-t border-white/10 bg-surface pt-3 md:col-span-2`}>
          <Button disabled={isCreateDisabled} type="submit" aria-busy={isLoading} className="relative w-full overflow-hidden rounded-md">
            {isLoading && (
              <span style={{ width: `${uploadProgress}%` }} className="absolute inset-y-0 left-0 bg-black/15" aria-hidden="true" />
            )}
            {isLoading ? (
              <span className="relative">
                {translatingTags && !isPreparingAudio ? "Waiting for tag translations…" : uploadButtonLabel({
                  preparing: isPreparingAudio,
                  compressSizes,
                  storing: isStoringSong,
                  percent: uploadProgress,
                  speed: uploadSpeed,
                  timeLeft: uploadTimeLeft,
                })}
              </span>
            ) : (
              <span className="inline-flex items-center justify-center gap-2">
                <span>Create</span>
                {!isCreateDisabled && editingPlaylistId === null && (
                  <span
                    aria-hidden="true"
                    title="Keyboard shortcut: Ctrl+Enter"
                    className="inline-flex items-center gap-1 rounded border border-black/20 bg-black/10 px-1.5 py-0.5 text-xs font-medium leading-none text-black/75">
                    <kbd>Ctrl</kbd>
                    <span>+</span>
                    <FiCornerDownLeft size={13} />
                  </span>
                )}
                <span className="sr-only">Keyboard shortcut: Ctrl+Enter</span>
              </span>
            )}
          </Button>
        </div>
      </form>
      {duplicateSong && (
        <DuplicateSongModal
          song={duplicateSong}
          onTagsSaved={updateDuplicateTags}
          onRename={uploadWithNewName}
          onReplace={replaceExistingSong}
          onCancel={cancelDuplicateUpload}
        />
      )}
      {confirmDiscard && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="discard-add-song-title"
            aria-describedby="discard-add-song-description"
            className="w-full max-w-sm rounded-lg border border-white/10 bg-surface p-5 shadow-2xl">
            <h2 id="discard-add-song-title" className="text-center text-xl font-bold text-white">
              Close and discard changes?
            </h2>
            <p id="discard-add-song-description" className="mb-5 mt-2 text-center text-sm text-neutral-300">
              The song details you entered will be lost.
            </p>
            <div className="flex flex-col gap-2 min-[360px]:flex-row">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmDiscard(false)}
                className="flex-1 rounded-md border border-white/10 bg-elevated px-4 py-2.5 text-sm font-semibold text-neutral-300 transition hover:bg-elevated/80">
                Keep editing
              </button>
              <button
                type="button"
                onClick={discardAndClose}
                className="flex-1 rounded-md bg-red-500/90 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-red-500">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      </>
    </Modal>
  )
}

export default AddASongModal
