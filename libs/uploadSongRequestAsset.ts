import { httpErrorMessage } from "@/libs/errorText"
import { songRequestAssetRules, songRequestFileType, type SongRequestAssetKind } from "@/libs/songRequestInput"
import supabaseClient from "@/libs/supabaseClient"

export async function uploadSongRequestAsset(
  kind: SongRequestAssetKind,
  path: string,
  file: File,
  onProgress: (percent: number) => void,
) {
  const { data: { session }, error } = await supabaseClient.auth.getSession()
  if (error || !session) throw new Error("Sign in again before uploading your suggestion.")

  const { extension, type } = songRequestFileType(kind, file)
  if (!path.endsWith(`.${extension}`)) throw new Error(`Choose a .${path.split(".").pop()} ${kind} file for this draft, or discard the draft to start over.`)
  const { bucket } = songRequestAssetRules[kind]
  const endpoint = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "")
  const apiKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!endpoint || !apiKey) throw new Error("Song suggestion uploads are currently unavailable. Try again later.")
  const objectPath = path.split("/").map(encodeURIComponent).join("/")
  const url = `${endpoint}/storage/v1/object/${bucket}/${objectPath}`

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.round(100 * event.loaded / event.total))
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve()
        return
      }

      reject(new Error(httpErrorMessage({ action: `Upload the ${kind}`, status: xhr.status, bodyText: xhr.responseText })))
    }
    xhr.onerror = () => reject(new Error(`The ${kind} upload was interrupted. Check your connection and try again.`))
    xhr.ontimeout = () => reject(new Error(`The ${kind} upload timed out. Try the same draft again.`))
    xhr.open("POST", url)
    xhr.timeout = 10 * 60_000
    xhr.setRequestHeader("apikey", apiKey)
    xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`)
    xhr.setRequestHeader("Content-Type", type)
    xhr.setRequestHeader("Cache-Control", "max-age=0")
    xhr.setRequestHeader("x-upsert", "false")
    xhr.send(file)
  })
}
