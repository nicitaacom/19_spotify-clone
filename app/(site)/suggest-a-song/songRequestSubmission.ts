import { fetchSongRequestJson } from "@/libs/songRequestClient"
import {
  parseSongRequestInput, songRequestAssetKinds, songRequestFileType,
  type SongRequestActivity, type SongRequestAssetKind, type SongRequestDraft, type SongRequestQuota,
  type SongRequestState, type StartSongRequestResult,
} from "@/libs/songRequestInput"
import { uploadSongRequestAsset } from "@/libs/uploadSongRequestAsset"

const requestPath = "/api/song-requests"
type SongRequestFiles = Record<SongRequestAssetKind, File | null>

export function loadSongRequestState(signal?: AbortSignal) {
  return fetchSongRequestJson<SongRequestState>(requestPath, "Check suggestion allowance", { signal })
}

export function readSongRequestFiles(values: FormData): SongRequestFiles {
  const audio = values.get("audio")
  const cover = values.get("cover")
  return { audio: audio instanceof File ? audio : null, cover: cover instanceof File ? cover : null }
}

export function startSongRequestDraft(id: string, values: FormData, files: SongRequestFiles) {
  const input = parseSongRequestInput({
    title: values.get("title"), author: values.get("author"), audioUrl: values.get("audioUrl"),
    audioExtension: songRequestFileType("audio", files.audio).extension,
    coverExtension: songRequestFileType("cover", files.cover).extension,
  })
  return fetchSongRequestJson<StartSongRequestResult>(requestPath, "Start song suggestion", { method: "POST", body: { id, ...input } })
}

export function submitSongRequestDraft(id: string) {
  return fetchSongRequestJson<{ quota: SongRequestQuota }>(`${requestPath}/${id}`, "Send song suggestion", { method: "POST" })
}

export function deleteSongRequestDraft(id: string) {
  return fetchSongRequestJson<{ quota: SongRequestQuota }>(`${requestPath}/${id}`, "Discard song suggestion draft", { method: "DELETE" })
}

export async function uploadSongRequestDraftFiles(
  draft: SongRequestDraft,
  files: SongRequestFiles,
  onActivity: (activity: SongRequestActivity) => void,
  onFileStored: (draft: SongRequestDraft) => void,
) {
  let currentDraft = draft

  for (const kind of songRequestAssetKinds) {
    if (currentDraft[`${kind}_uploaded`]) continue
    const file = files[kind]
    if (!file) throw new Error(`Choose the ${kind} file to continue this suggestion.`)

    const label = `Uploading ${kind}…`
    const trackUpload = (percent: number) => onActivity({ label, percent })
    trackUpload(0)
    await uploadSongRequestAsset(kind, currentDraft[`${kind}_path`], file, trackUpload)
    currentDraft = { ...currentDraft, [`${kind}_uploaded`]: true }
    onFileStored(currentDraft)
  }
}
