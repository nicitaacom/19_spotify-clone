import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Song } from '@/types'

const mocks = vi.hoisted(() => ({ pathname: '/', currentPlaylist: null as { id: string; slug: string; title: string } | null, add: vi.fn(), similar: [] as { id: string; playlists: { id: string; title: string; slug: string }[] }[], memberships: [{ id: 'p1', title: 'Playlist', slug: 'playlist' }] }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {} }), usePathname: () => mocks.pathname }))
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/hooks/useOwnerStore', () => ({ default: () => ({ isOwner: true }) }))
vi.mock('@/actions/songPlaylists', () => ({ getSongPlaylists: async () => mocks.memberships, getSimilarSongPlaylists: async () => mocks.similar }))
vi.mock('@/hooks/useUser', () => ({ useUser: () => ({ user: { id: 'user1' } }) }))
vi.mock('@/libs/addSongToPlaylist', () => ({ addSongToPlaylist: mocks.add }))
vi.mock('@/libs/supabaseClient', () => ({ default: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.currentPlaylist, error: null }) }) }) }) }) } }))
vi.mock('@/libs/fetchBilingualSongTags', () => ({ fetchBilingualSongTags: async (tags: string[]) => tags }))
vi.mock('@/components/Modal', () => ({ default: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => isOpen ? <div>{children}</div> : null }))

import EditSongModal from '@/components/EditSongModal'
import useEditSongModal from '@/hooks/useEditSongModal'
import useAddToPlaylistModal from '@/hooks/useAddToPlaylistModal'

afterEach(() => { cleanup(); useEditSongModal.getState().onClose(); useAddToPlaylistModal.getState().onClose(); vi.unstubAllGlobals(); mocks.pathname = '/'; mocks.currentPlaylist = null; mocks.similar = []; mocks.memberships = [{ id: 'p1', title: 'Playlist', slug: 'playlist' }]; mocks.add.mockReset() })

test('offers to add the song to the current playlist and refreshes memberships', async () => {
  mocks.pathname = '/playlists/current'
  mocks.currentPlaylist = { id: 'p2', title: 'Current playlist', slug: 'current' }
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ song: { tags: [] } }), { status: 200 })))
  mocks.add.mockImplementation(async () => { mocks.memberships = [...mocks.memberships, mocks.currentPlaylist!] })
  useEditSongModal.getState().onOpen({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '' } as Song, vi.fn())
  render(<EditSongModal />)
  await userEvent.click(await screen.findByRole('button', { name: '+ Add to this playlist (Current playlist)' }))
  await waitFor(() => expect(mocks.add).toHaveBeenCalledWith('p2', '1'))
  await screen.findByRole('link', { name: 'Current playlist' })
  expect(screen.queryByRole('button', { name: '+ Add to this playlist (Current playlist)' })).toBeNull()
})

test('Ctrl+Enter saves the edit, including an uncommitted tag, and is disabled while another modal is open', async () => {
  const patch = vi.fn(async (_url: string, options?: RequestInit) => options?.method === 'PATCH'
    ? new Response('{}', { status: 200 })
    : new Response(JSON.stringify({ song: { tags: ['focus'] } }), { status: 200 }))
  vi.stubGlobal('fetch', patch)
  const update = vi.fn()
  useEditSongModal.getState().onOpen({ id: '1', title: 'Song', author: 'Artist', tags: ['focus'], image_path: '' } as Song, update)
  render(<EditSongModal />)
  const user = userEvent.setup()
  await screen.findByText('Playlist')
  await user.click(screen.getByText('+ Add to playlist'))
  fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true })
  expect(patch.mock.calls.filter(([, options]) => options?.method === 'PATCH')).toHaveLength(0)
  useAddToPlaylistModal.getState().onClose()
  const tagInput = screen.getByLabelText('Tags (image that comes with music)')
  await user.type(tagInput, 'work')
  fireEvent.keyDown(tagInput, { key: 'Enter', ctrlKey: true, repeat: true })
  expect(patch.mock.calls.filter(([, options]) => options?.method === 'PATCH')).toHaveLength(0)
  fireEvent.keyDown(tagInput, { key: 'Enter', ctrlKey: true })
  await waitFor(() => expect(update).toHaveBeenCalledOnce())
  const request = patch.mock.calls.find(([, options]) => options?.method === 'PATCH')![1]!
  expect(JSON.parse(String((request.body as FormData).get('tags')))).toEqual(['focus', 'work'])
})


test('separates this song’s playlists from similar song records', async () => {
  mocks.memberships = [{ id: 'p1', title: 'First playlist', slug: 'first' }, { id: 'p2', title: 'Second playlist', slug: 'second' }]
  mocks.similar = [{ id: '2', playlists: [{ id: 'p3', title: 'Other playlist', slug: 'other' }] }]
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ song: { tags: [] } }), { status: 200 })))
  useEditSongModal.getState().onOpen({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '' } as Song, vi.fn())
  render(<EditSongModal />)
  expect((await screen.findByRole('link', { name: 'First playlist' })).closest('p')?.textContent).toContain('First playlist, Second playlist')
  expect((await screen.findByRole('link', { name: 'Other playlist' })).closest('p')?.textContent).toContain('Song #2:')
  expect(screen.getByText(/separate song records/)).toBeTruthy()
})
