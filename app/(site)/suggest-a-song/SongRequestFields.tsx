import Input from "@/components/Input"
import { SONG_REQUEST_TITLE_LIMIT, SONG_REQUEST_URL_LIMIT, songRequestAssetKinds, songRequestAssetRules, type SongRequestAssetKind, type SongRequestDraft } from "@/libs/songRequestInput"

const trackFields = [{ name: "title", label: "Title" }, { name: "author", label: "Artist" }] as const

function SongRequestFileField({ kind, uploaded }: { kind: SongRequestAssetKind; uploaded: boolean }) {
  const { label, formats, mimeTypes } = songRequestAssetRules[kind]
  const id = `request-${kind}`

  if (uploaded) {
    return (
      <div className="space-y-1.5 text-sm">
        <p className="font-medium text-neutral-200">{label}</p>
        <p className="text-neon">Uploaded</p>
      </div>
    )
  }

  const accept = [...Object.keys(mimeTypes).map(extension => `.${extension}`), ...Array.from(new Set(Object.values(mimeTypes)))].join(",")
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-neutral-200">{label}</label>
      <Input id={id} name={kind} type="file" accept={accept} required aria-describedby={`${id}-types`} className="file:mr-3 file:text-neon" />
      <p id={`${id}-types`} className="text-xs text-neutral-400">{formats}</p>
    </div>
  )
}

export default function SongRequestFields({ draft, disabled }: { draft: SongRequestDraft | null; disabled: boolean }) {
  const readOnly = Boolean(draft)
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {trackFields.map(({ name, label }) => (
          <label key={name} className="min-w-0 space-y-1.5 text-sm font-medium text-neutral-200">
            <span>{label}</span>
            <Input key={draft?.id} name={name} required maxLength={SONG_REQUEST_TITLE_LIMIT} defaultValue={draft?.[name]} readOnly={readOnly} />
          </label>
        ))}
      </div>
      {songRequestAssetKinds.map(kind => <SongRequestFileField key={kind} kind={kind} uploaded={draft?.[`${kind}_uploaded`] ?? false} />)}
      <label className="block space-y-1.5 text-sm font-medium text-neutral-200">
        <span>Audio URL <span className="font-normal text-neutral-400">(optional)</span></span>
        <Input key={draft?.id} name="audioUrl" type="url" maxLength={SONG_REQUEST_URL_LIMIT} placeholder="https://" defaultValue={draft?.audio_url ?? ""} readOnly={readOnly} />
      </label>
    </fieldset>
  )
}
