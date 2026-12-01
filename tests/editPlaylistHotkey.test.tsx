import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import PlaylistEditor from '@/app/(site)/playlists/components/PlaylistEditor'
import { useAreYouSureModals } from '@/store/modals/useAreYouSureModals'
import type { PlaylistDetail } from '@/types'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {} }) }))
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn() } }))
vi.mock('@/libs/supabaseClient', () => ({ default: {} }))

const playlist: PlaylistDetail = {
  id: 'p1',
  created_at: '',
  updated_at: '',
  user_id: 'owner',
  slug: 'my-playlist',
  title: 'My playlist',
  description: null,
  visibility: 'public',
  author: { id: 'owner', username: 'owner' },
  commerce: {
    price_cents: 300,
    youtube_url: 'https://www.youtube.com/playlist?list=PLabcdefghijk',
    can_manage: true,
    purchased: false,
    sales_enabled: false,
    paid_song_count: 0,
  },
  songs: [],
}

afterEach(() => {
  cleanup()
  useAreYouSureModals.getState().handleCancel()
  vi.unstubAllGlobals()
})

function saveResponse() {
  return new Response('{}', { headers: { 'Content-Type': 'application/json' } })
}

test('Ctrl+Enter from the description saves the draft only once', async () => {
  const request = vi.fn(async (_url: string, _options: RequestInit) => saveResponse())
  vi.stubGlobal('fetch', request)
  const onClose = vi.fn()
  render(<PlaylistEditor playlist={playlist} onClose={onClose} />)

  const save = screen.getByRole('button', { name: 'Save' })
  expect(save.getAttribute('aria-keyshortcuts')).toBe('Control+Enter')
  const description = screen.getByRole('textbox', { name: 'Description' })
  description.focus()
  fireEvent.change(description, { target: { value: 'New description' } })
  fireEvent.keyDown(description, { key: 'Enter', ctrlKey: true, repeat: true })
  expect(request).not.toHaveBeenCalled()

  act(() => {
    fireEvent.keyDown(description, { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(description, { key: 'Enter', ctrlKey: true })
  })

  await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/playlists/manage', expect.objectContaining({ method: 'POST' }))
  expect(JSON.parse(String(request.mock.calls[0][1].body))).toMatchObject({ description: 'New description' })
})

test('Ctrl+Enter respects required fields and pauses for delete confirmation', async () => {
  const request = vi.fn(async () => saveResponse())
  vi.stubGlobal('fetch', request)
  const onClose = vi.fn()
  render(<PlaylistEditor playlist={playlist} onClose={onClose} />)

  const youtube = screen.getByRole('textbox', { name: /YouTube playlist link/ })
  fireEvent.change(youtube, { target: { value: '' } })
  fireEvent.keyDown(youtube, { key: 'Enter', ctrlKey: true })
  expect(request).not.toHaveBeenCalled()

  fireEvent.change(youtube, { target: { value: playlist.commerce?.youtube_url } })
  fireEvent.click(screen.getByRole('button', { name: 'Delete playlist' }))
  expect(useAreYouSureModals.getState().currentModalId).toBe('areYouSureDeletePlaylist')
  fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true })
  expect(request).not.toHaveBeenCalled()

  await act(async () => useAreYouSureModals.getState().handleCancel())
  fireEvent.keyDown(youtube, { key: 'Enter', ctrlKey: true })
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
})
