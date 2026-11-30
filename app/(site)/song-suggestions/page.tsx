import Link from "next/link"
import { redirect } from "next/navigation"

import Header from "@/components/Header"
import AuthPanel from "@/components/auth/AuthPanel"
import { getSignedInUser } from "@/libs/getIsOwner"
import { isOwnerId } from "@/libs/getOwnerIds"
import { SONG_REQUEST_PAGE_SIZE, songRequestReviewStatuses, type SongRequestReviewStatus } from "@/libs/songRequestInput"
import { songRequestUnavailableMessage } from "@/libs/songRequestHttp"
import { songSuggestionsLink, suggestSongLink } from "@/libs/songRequestLinks"
import { cleanupSongRequestMedia } from "@/libs/songRequestMedia"
import { listSongRequests } from "@/libs/songRequests"

import SongRequestReview from "./SongRequestReview"

export const metadata = { title: songSuggestionsLink.label }

const statusLabels: Record<SongRequestReviewStatus, string> = { pending: "Pending", approved: "Approved", rejected: "Rejected" }

type SearchParams = { status?: string; page?: string; auth_error?: string | string[] }

function queueLink(status: SongRequestReviewStatus, page = 1) {
  const query = new URLSearchParams({ status })
  if (page > 1) query.set("page", String(page))
  return `${songSuggestionsLink.href}?${query}`
}

export default async function SongSuggestionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await getSignedInUser()
  const isOwner = isOwnerId(user?.id)
  if (user && !isOwner) redirect(suggestSongLink.href)

  const params = await searchParams
  const authError = typeof params.auth_error === "string" ? params.auth_error : undefined
  const content = user ? await renderSongSuggestionQueue(params) : (
    <div className="mx-auto max-w-6xl space-y-4 px-[var(--page-inset)] pb-8 pt-5">
      <p className="text-neutral-300">This feature is for logged in users</p>
      <AuthPanel returnTo={songSuggestionsLink.href} initialError={authError} />
    </div>
  )

  return (
    <div className="min-h-full w-full rounded-lg bg-surface text-white">
      <Header showAuthActions={Boolean(user)}>
        <h1 className="text-3xl font-semibold tracking-tight">{songSuggestionsLink.label}</h1>
      </Header>
      {content}
    </div>
  )
}

async function renderSongSuggestionQueue(params: SearchParams) {
  const status = songRequestReviewStatuses.find(item => item === params.status) ?? "pending"
  const pageNumber = Number(params.page)
  const page = Number.isSafeInteger(pageNumber) && pageNumber > 0 && pageNumber < 1_000_000 ? pageNumber : 1

  const [queue] = await Promise.all([
    listSongRequests(status, page).then(data => ({ ...data, error: "" })).catch((error: unknown) => ({
      items: [], quotasByUser: {}, total: 0, error: songRequestUnavailableMessage(error),
    })),
    cleanupSongRequestMedia(),
  ])
  const lastPage = Math.max(1, Math.ceil(queue.total / SONG_REQUEST_PAGE_SIZE))
  if (!queue.error && page > lastPage) redirect(queueLink(status, lastPage))
  const previousPageHref = page > 1 ? queueLink(status, page - 1) : undefined

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-[var(--page-inset)] pb-8 pt-4">
      <nav aria-label="Suggestion status" className="flex flex-wrap gap-2">
        {songRequestReviewStatuses.map(item => (
          <Link
            key={item} href={queueLink(item)} prefetch={false} aria-current={status === item ? "page" : undefined}
            className="rounded-md border border-white/10 px-3 py-2 text-sm text-neutral-300 hover:text-white aria-[current=page]:border-neon/40 aria-[current=page]:bg-neon/10 aria-[current=page]:text-neon">
            {statusLabels[item]}
          </Link>
        ))}
      </nav>
      {queue.error ? <p role="alert" className="text-sm text-red-300">{queue.error}</p> : (
        <SongRequestReview items={queue.items} quotasByUser={queue.quotasByUser} status={status}
          fallbackPageHref={page === lastPage ? previousPageHref : undefined} />
      )}
      {!queue.error && lastPage > 1 && (
        <nav aria-label="Suggestion pages" className="flex flex-wrap items-center gap-4 text-sm">
          {previousPageHref && <Link href={previousPageHref} prefetch={false} className="text-neon">Previous</Link>}
          <span className="text-neutral-400">Page {page}</span>
          {page < lastPage && <Link href={queueLink(status, page + 1)} prefetch={false} className="text-neon">Next</Link>}
        </nav>
      )}
    </div>
  )
}
