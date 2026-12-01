import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const fixture = vi.hoisted(() => ({
  confirm: vi.fn(), remove: vi.fn(), push: vi.fn(), refresh: vi.fn(), success: vi.fn(), error: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: fixture.push, refresh: fixture.refresh }) }))
vi.mock('react-hot-toast', () => ({ default: { success: fixture.success, error: fixture.error } }))
vi.mock('@/store/modals/useAreYouSureModals', () => ({ useAreYouSureModals: () => ({ openModal: fixture.confirm }) }))

import DeletePlaylistButton from '@/app/(site)/playlists/components/DeletePlaylistButton'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })

test('deletes only after confirmation and returns to playlists', async () => {
  fixture.confirm.mockResolvedValue(true)
  fixture.remove.mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fixture.remove)
  render(<DeletePlaylistButton id="p1" title="My playlist" />)
  await userEvent.click(screen.getByRole('button', { name: 'Delete playlist' }))
  await waitFor(() => expect(fixture.push).toHaveBeenCalledWith('/playlists'))
  expect(fixture.confirm).toHaveBeenCalledWith('areYouSureDeletePlaylist', { title: 'My playlist' })
  expect(fixture.remove).toHaveBeenCalledExactlyOnceWith('/api/playlists/p1', { method: 'DELETE' })
  expect(fixture.success).toHaveBeenCalledWith('Playlist deleted.')
})

test('canceling or a denied deletion never reports success', async () => {
  fixture.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  fixture.remove.mockResolvedValue(new Response('Playlist not found.', { status: 404 }))
  vi.stubGlobal('fetch', fixture.remove)
  render(<DeletePlaylistButton id="p1" title="My playlist" />)
  const button = screen.getByRole('button', { name: 'Delete playlist' })
  await userEvent.click(button)
  expect(fixture.remove).not.toHaveBeenCalled()
  await userEvent.click(button)
  await waitFor(() => expect(fixture.error).toHaveBeenCalled())
  expect(fixture.success).not.toHaveBeenCalled()
  expect(fixture.push).not.toHaveBeenCalled()
})
