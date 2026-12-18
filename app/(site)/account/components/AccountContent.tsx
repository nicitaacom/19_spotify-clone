"use client"

import Link from "next/link"
import { useState, type ReactNode } from "react"
import { FiCreditCard, FiDownload, FiInbox, FiMonitor, FiMusic, FiUpload } from "react-icons/fi"
import type { IconType } from "react-icons"
import toast from "react-hot-toast"

import { useLayoutPreference } from "@/app/providers/LayoutPreferenceProvider"
import useDbBackupModal from "@/app/features/backup/useDbBackupModal"
import Button from "@/components/Button"
import useExclusivePlaybackPreferenceStore from "@/hooks/useExclusivePlaybackPreference"
import useUploadModal from "@/hooks/useUploadModal"
import { useUser } from "@/hooks/useUser"
import { errorText } from "@/libs/errorText"
import { postData } from "@/libs/helpers"
import type { LayoutPreset } from "@/libs/layoutPreference"
import { songSuggestionsLink } from "@/libs/songRequestLinks"

const actionClassName = "inline-flex w-fit items-center gap-2 rounded-lg border-white/20 bg-elevated px-4 py-2.5 text-sm text-white hover:border-neon/40 hover:bg-neon/10 hover:text-neon focus-visible:outline-neon"
const layouts = [
  {
    value: "4:3",
    label: "Stretched",
    preview: "w-1/3"
  },
  {
    value: "16:9",
    label: "Standard",
    preview: "w-1/4"
  },
] as const satisfies readonly { value: LayoutPreset; label: string; preview: string }[]

function SettingsSection({ title, description, icon: Icon, children }: {
  title: string
  description: string
  icon: IconType
  children: ReactNode
}) {
  return (
    <section className="min-w-0 rounded-xl border border-white/10 bg-elevated/40 p-4 sm:p-5">
      <div className="flex gap-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-neon/10 text-neon">
          <Icon size={18} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="font-semibold text-white">{title}</h2>
          <p className="mt-1 text-sm leading-5 text-neutral-400">{description}</p>
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

function LayoutSettings() {
  const { preset, setPreset } = useLayoutPreference()

  return (
    <SettingsSection title="Layout" description="4:3 stretches the interface horizontally on wide screens. This browser remembers your choice." icon={FiMonitor}>
      <div className="grid grid-cols-2 gap-2 sm:gap-3" role="group" aria-label="Layout preset">
        {layouts.map(({ value, label, preview }) => {
          const selected = preset === value
          return (
            <button
              className={`flex min-w-0 flex-col items-start gap-2.5 rounded-lg border p-3 text-left transition-colors focus-visible:outline-neon ${
                selected ? "border-neon/60 bg-neon/10 text-neon" : "border-white/10 bg-surface text-neutral-400 hover:border-white/25 hover:text-white"
              }`}
              key={value}
              type="button"
              aria-pressed={selected}
              onClick={() => setPreset(value)}>
              <span className="flex aspect-video w-[3.125rem] rounded border border-current p-1" aria-hidden="true">
                <span className={`${preview} border-r border-current opacity-60`} />
                <span className="ml-1 flex-1 rounded-sm bg-current opacity-25" />
              </span>
              <span className="text-sm font-semibold">{value} <span className="font-normal text-neutral-300">{label}</span></span>
            </button>
          )
        })}
      </div>
    </SettingsSection>
  )
}

function PlaybackSettings({ userId }: { userId: string }) {
  const { hasHydrated: hydrated, enabledByUserId, setEnabled } = useExclusivePlaybackPreferenceStore()
  const enabled = enabledByUserId[userId] ?? false
  const isPusherConfigured = Boolean(process.env.NEXT_PUBLIC_PUSHER_APP_KEY)
  const title = "Play in one tab at a time"

  return (
    <SettingsSection title="Playback" description="Manage what happens when you listen in multiple tabs." icon={FiMusic}>
      <div className="flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-surface p-3 sm:items-center">
        <div>
          <label htmlFor="exclusive-playback-toggle" className="text-sm font-medium text-white">{title}</label>
          <p id="exclusive-playback-description" className="mt-1 text-xs leading-5 text-neutral-400">
            When music starts in another tab signed into this account with this setting on, playback here pauses.
            This applies to the player, Slow &amp; Reverb, and 8D Generator.
          </p>
          {!isPusherConfigured && <p className="mt-1 text-xs text-amber-300">Playback synchronization is currently unavailable.</p>}
        </div>
        <button
          className={`relative h-7 w-12 shrink-0 rounded-full ring-1 ring-inset transition focus-visible:outline-neon ${
            enabled ? "bg-neon/30 ring-neon/60" : "bg-neutral-700 ring-white/15"
          } disabled:cursor-not-allowed disabled:opacity-50`}
          id="exclusive-playback-toggle"
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-describedby="exclusive-playback-description"
          disabled={!hydrated || !isPusherConfigured}
          onClick={() => setEnabled(userId, !enabled)}>
          <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-5" : "translate-x-0"}`} />
        </button>
      </div>
    </SettingsSection>
  )
}

export default function AccountContent({ isOwner }: { isOwner: boolean }) {
  const { isLoading, subscription, user } = useUser()
  const dbBackupModal = useDbBackupModal()
  const { transferActive } = useDbBackupModal()
  const uploadModal = useUploadModal()
  const [openingPortal, setOpeningPortal] = useState(false)
  const canAdminister = isOwner && Boolean(user && !user.is_anonymous)

  const openCustomerPortal = async () => {
    setOpeningPortal(true)

    try {
      const { url } = await postData<{ url: string }>({ url: "/api/create-portal-link" })
      window.location.assign(url)
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setOpeningPortal(false)
    }
  }

  return (
    <div className="mx-auto grid max-w-[calc(56rem+2*var(--page-inset))] gap-3 px-[var(--page-inset)] pb-8 pt-4 sm:gap-4">
      {user && <p className="break-words text-sm text-neutral-400">Signed in as <span className="font-medium text-white">{user.email ?? "your account"}</span></p>}
      <LayoutSettings />
      {user && <PlaybackSettings userId={user.id} />}
      <SettingsSection title="Downloads" description={user && !user.is_anonymous
        ? "Save available free songs and tracks from playlists you bought, organized by playlist."
        : "Save available free songs in playlist folders. Sign in to access more tracks."} icon={FiDownload}>
        <Button className={actionClassName} disabled={transferActive} onClick={() => {
          const modal = useDbBackupModal.getState()
          if (!modal.songExportOpen) modal.setSongExportOpen(true)
        }}>
          <FiDownload aria-hidden="true" /> Download available songs
        </Button>
      </SettingsSection>
      {canAdminister && (
        <SettingsSection title="Library" description="Add songs to the library." icon={FiUpload}>
          <div className="flex flex-wrap gap-2">
            <Button className={actionClassName} onClick={uploadModal.onOpen}><FiUpload aria-hidden="true" /> Upload song</Button>
            <Link href={songSuggestionsLink.href} className={`${actionClassName} border md:hidden`}><FiInbox aria-hidden="true" /> {songSuggestionsLink.label}</Link>
          </div>
        </SettingsSection>
      )}
      {canAdminister && (
        <SettingsSection title="Site backup" description="Download or restore the complete database and media as one archive." icon={FiDownload}>
          <Button className={actionClassName} disabled={transferActive} onClick={dbBackupModal.onOpen}><FiDownload aria-hidden="true" /> Backup &amp; Restore</Button>
        </SettingsSection>
      )}
      {subscription && (
        <SettingsSection title="Subscription" description={subscription.prices?.products?.name ?? "Manage your active plan."} icon={FiCreditCard}>
          <Button className={actionClassName} disabled={openingPortal || isLoading} onClick={openCustomerPortal}>
            {openingPortal ? "Opening customer portal…" : "Open customer portal"}
          </Button>
        </SettingsSection>
      )}
    </div>
  )
}
