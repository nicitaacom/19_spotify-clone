import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Song } from '@/types'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/hooks/useModalAnimation', () => ({ useModalAnimation: (open: boolean) => open }))
vi.mock('@/app/features/backup/ModalContainer', () => ({ ModalContainer: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => isOpen ? <div>{children}</div> : null }))

import DeleteSongButton from '@/components/DeleteSongButton'
import { AreYouSureModalsProvider } from '@/components/modals/AreYouSureModalsProvider'
import useDeletedSongs from '@/hooks/useDeletedSongs'

const song = { id: '17', title: 'Target song', author: 'Artist', user_id: 'owner', song_path: '', image_path: '' } as Song

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useDeletedSongs.setState({ ids: new Set() })
})

test('permanent song deletion requires the exact confirmation phrase and resets after cancellation', async () => {
  const request = vi.fn(async () => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', request)
  render(<><DeleteSongButton song={song} /><AreYouSureModalsProvider /></>)
  await userEvent.click(screen.getByRole('button', { name: 'Delete Target song' }))
  const confirmButton = screen.getByRole('button', { name: 'Delete' })
  const input = screen.getByLabelText('Type DELETE PERMANENTLY to confirm')
  expect(confirmButton.hasAttribute('disabled')).toBe(true)
  await userEvent.type(input, 'DELETE')
  expect(confirmButton.hasAttribute('disabled')).toBe(true)
  expect(request).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete Target song' }))
  const resetInput = screen.getByLabelText('Type DELETE PERMANENTLY to confirm') as HTMLInputElement
  expect(resetInput.value).toBe('')
  await userEvent.type(resetInput, 'DELETE PERMANENTLY')
  expect(screen.getByRole('button', { name: 'Delete' }).hasAttribute('disabled')).toBe(false)
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/songs/17/delete', { method: 'DELETE' }))
})
