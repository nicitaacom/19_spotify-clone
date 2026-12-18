import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const fixture = vi.hoisted(() => ({
  remove: vi.fn(), push: vi.fn(), refresh: vi.fn(), success: vi.fn(), error: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: fixture.push, refresh: fixture.refresh }) }))
vi.mock('react-hot-toast', () => ({ default: { success: fixture.success, error: fixture.error } }))

import DeletePlaylistButton from '@/app/(site)/playlists/components/DeletePlaylistButton'
import { AreYouSureModalsProvider } from '@/components/modals/AreYouSureModalsProvider'
import { useAreYouSureModals } from '@/store/modals/useAreYouSureModals'

afterEach(() => {
  cleanup();
  useAreYouSureModals.getState().handleCancel();
  vi.unstubAllGlobals();
  vi.resetAllMocks()
})

test('requires the exact playlist confirmation phrase before deleting', async () => {
  fixture.remove.mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fixture.remove)
  render(<><DeletePlaylistButton id="p1" title="My playlist" /><AreYouSureModalsProvider /></>)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Delete playlist' }))
  expect(screen.getByRole('heading', { name: 'Delete playlist?' })).toBeTruthy()
  expect(screen.getByText('“My playlist”').parentElement?.textContent).toBe('This permanently deletes only the playlist “My playlist”. Its songs stay in your library.')
  const input = screen.getByLabelText('Type DELETE PLAYLIST to confirm')
  const confirm = screen.getByRole('button', { name: 'Delete' })
  expect(confirm.hasAttribute('disabled')).toBe(true)
  await user.type(input, 'delete playlist')
  expect(confirm.hasAttribute('disabled')).toBe(true)
  await user.clear(input)
  await user.type(input, 'DELETE PLAYLIST')
  expect(confirm.hasAttribute('disabled')).toBe(false)
  expect(fixture.remove).not.toHaveBeenCalled()
  await user.click(confirm)
  await waitFor(() => expect(fixture.push).toHaveBeenCalledWith('/playlists'))
  expect(fixture.remove).toHaveBeenCalledExactlyOnceWith('/api/playlists/p1', { method: 'DELETE' })
  expect(fixture.success).toHaveBeenCalledWith('Playlist deleted.')
})

test('canceling or a denied deletion never reports success', async () => {
  fixture.remove.mockResolvedValue(new Response('Playlist not found.', { status: 404 }))
  vi.stubGlobal('fetch', fixture.remove)
  render(<><DeletePlaylistButton id="p1" title="My playlist" /><AreYouSureModalsProvider /></>)
  const user = userEvent.setup()
  const button = screen.getByRole('button', { name: 'Delete playlist' })
  await user.click(button)
  await user.type(screen.getByLabelText('Type DELETE PLAYLIST to confirm'), 'DELETE PLAYLIST')
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(fixture.remove).not.toHaveBeenCalled()
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Delete playlist?' })).toBeNull())
  await user.click(button)
  const input = screen.getByLabelText<HTMLInputElement>('Type DELETE PLAYLIST to confirm')
  expect(input.value).toBe('')
  await user.type(input, 'DELETE PLAYLIST')
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(fixture.error).toHaveBeenCalled())
  expect(fixture.success).not.toHaveBeenCalled()
  expect(fixture.push).not.toHaveBeenCalled()
})
