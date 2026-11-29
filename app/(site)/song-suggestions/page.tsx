import Link from "next/link"
import { redirect } from "next/navigation"

import Header from "@/components/Header"
import { getIsOwner } from "@/libs/getIsOwner"
import { SONG_REQUEST_PAGE_SIZE, songRequestReviewStatuses, type SongRequestReviewStatus } from "@/libs/songRequestInput"
import { songRequestUnavailableMessage } from "@/libs/songRequestHttp"
import { cleanupSongRequestMedia } from "@/libs/songRequestMedia"
import { listSongRequests } from "@/libs/songRequests"

import SongRequestReview from "./SongRequestReview"

export const metadata = { title: "Song Suggestions" }

const statusLabels: Record<SongRequestReviewStatus, string> = { pending: "Pending", approved: "Approved", rejected: "Rejected" }

function queueLink(status: SongRequestReviewStatus, page = 1) {
  const query = new URLSearchParams({ status })
  if (page > 1) query.set("page", String(page))
  return `/song-suggestions?${query}`
}

export default async function SongSuggestionsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const isOwner = await getIsOwner()
  if (!isOwner) redirect("/")

  const params = await searchParams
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
    <div className="min-h-full w-full rounded-lg bg-surface text-white">
      <Header>
        <h1 className="text-3xl font-semibold tracking-tight">Song Suggestions</h1>
      </Header>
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
    </div>
  )
}
