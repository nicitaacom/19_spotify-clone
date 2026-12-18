import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Song } from '@/types'

const mocks = vi.hoisted(() => ({ pathname: '/', currentPlaylist: null as { id: string; slug: string; title: string } | null, add: vi.fn(), translate: vi.fn(async (tags: string[]) => tags), similar: [] as { id: string; playlists: { id: string; title: string; slug: string }[] }[], memberships: [{ id: 'p1', title: 'Playlist', slug: 'playlist', canRemove: true }] }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {} }), usePathname: () => mocks.pathname }))
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/hooks/useOwnerStore', () => ({ default: () => ({ isOwner: true }) }))
vi.mock('@/actions/songPlaylists', () => ({ getSongPlaylists: async () => mocks.memberships, getSimilarSongPlaylists: async () => mocks.similar }))
vi.mock('@/app/providers/UserProvider', () => ({ useUser: () => ({ user: { id: 'user1' } }) }))
vi.mock('@/libs/addSongToPlaylist', () => ({ addSongToPlaylist: mocks.add }))
vi.mock('@/libs/supabaseClient', () => ({ default: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.currentPlaylist, error: null }) }) }) }) }) } }))
vi.mock('@/libs/fetchBilingualSongTags', () => ({ fetchBilingualSongTags: mocks.translate }))
vi.mock('@/components/Modal', () => ({ default: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => isOpen ? <div>{children}</div> : null }))

import EditSongModal from '@/components/EditSongModal'
import useEditSongModal from '@/hooks/useEditSongModal'
import useAddToPlaylistModal from '@/hooks/useAddToPlaylistModal'

function openSong(song: Song, onUpdate: (updated: Song) => void, playlistId?: string) {
  useEditSongModal.getState().onOpen({ ...song, edit_context: { playlists: mocks.memberships, similarSongs: mocks.similar } }, onUpdate, playlistId,
    mocks.currentPlaylist ? { ...mocks.currentPlaylist, canRemove: true } : null)
}

afterEach(() => {
  cleanup();
  useEditSongModal.getState().onClose();
  useAddToPlaylistModal.getState().onClose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  mocks.pathname = '/';
  mocks.currentPlaylist = null;
  mocks.similar = [];
  mocks.memberships = [{ id: 'p1', title: 'Playlist', slug: 'playlist', canRemove: true }];
  mocks.add.mockReset();
  mocks.translate.mockClear()
})

test('saving an unchanged full list does not translate the tags again', async () => {
  const tags = Array.from({ length: 64 }, (_, index) => `tag${index}`)
  const patch = vi.fn(async (_url: string, _options?: RequestInit) => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', patch)
  const update = vi.fn()
  openSong({ id: '1', title: 'Song', author: 'Artist', tags, image_path: '', user_id: 'user1', song_path: '' }, update)
  render(<EditSongModal />)
  await userEvent.click(screen.getByRole('button', { name: /Save/ }))
  await waitFor(() => expect(update).toHaveBeenCalledOnce())
  expect(mocks.translate).not.toHaveBeenCalled()
  const form = patch.mock.calls[0][1]!.body as FormData
  expect(JSON.parse(String(form.get('tags')))).toEqual(tags)
})

test('opens with known playlist access and tags without fetching', async () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  openSong({ id: '1', title: 'Song', author: 'Artist', tags: ['focus'], image_path: '', user_id: 'user1', song_path: '', is_paid: true, requires_login: true } as Song, vi.fn(), 'p1')
  render(<EditSongModal />)
  expect(screen.getByRole('checkbox', { name: /This is paid song/ })).toHaveProperty('checked', true)
  expect(screen.getByRole('checkbox', { name: /Require login to listen/ })).toHaveProperty('checked', true)
  expect(screen.getByRole('link', { name: 'Playlist' })).toBeTruthy()
  expect(screen.getByText('focus')).toBeTruthy()
  await waitFor(() => expect(request).not.toHaveBeenCalled())
})

test('shows known playlist access even if extra playlist details are unavailable', () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  useEditSongModal.getState().onOpen({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '', is_paid: true } as Song, vi.fn(), 'p1')
  render(<EditSongModal />)
  expect(screen.getByRole('checkbox', { name: /This is paid song/ })).toHaveProperty('checked', true)
  expect(screen.getByText('Playlist information unavailable.')).toBeTruthy()
  expect(request).not.toHaveBeenCalled()
})

test('does not overwrite tags when they were not supplied with the song', async () => {
  const request = vi.fn(async (_url: string, _options?: RequestInit) => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', request)
  const update = vi.fn()
  useEditSongModal.getState().onOpen({ id: '1', title: 'Song', author: 'Artist', image_path: '', user_id: 'user1', song_path: '' } as Song, update, 'p1')
  render(<EditSongModal />)
  await userEvent.click(screen.getByRole('button', { name: /Save/ }))
  await waitFor(() => expect(update).toHaveBeenCalledOnce())
  const options = request.mock.calls[0][1] as RequestInit
  expect((options.body as FormData).has('tags')).toBe(false)
})

test('offers to add the song to the current playlist and refreshes memberships', async () => {
  mocks.pathname = '/playlists/current'
  mocks.currentPlaylist = { id: 'p2', title: 'Current playlist', slug: 'current' }
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ song: { tags: [] } }), { status: 200 })))
  mocks.add.mockImplementation(async () => { mocks.memberships = [...mocks.memberships, { ...mocks.currentPlaylist!, canRemove: true }] })
  openSong({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '' } as Song, vi.fn())
  render(<EditSongModal />)
  await userEvent.click(await screen.findByRole('button', { name: '+ Add to this playlist (Current playlist)' }))
  await waitFor(() => expect(mocks.add).toHaveBeenCalledWith('p2', '1'))
  await screen.findByRole('link', { name: 'Current playlist' })
  expect(screen.queryByRole('button', { name: '+ Add to this playlist (Current playlist)' })).toBeNull()
})

test('finds the current playlist when the editor opens without playlist context', async () => {
  mocks.pathname = '/playlists/current'
  mocks.currentPlaylist = { id: 'p2', title: 'Current playlist', slug: 'current' }
  useEditSongModal.getState().onOpen({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '', edit_context: { playlists: mocks.memberships, similarSongs: [] } } as Song, vi.fn())
  render(<EditSongModal />)
  await userEvent.click(await screen.findByRole('button', { name: '+ Add to this playlist (Current playlist)' }))
  await waitFor(() => expect(mocks.add).toHaveBeenCalledWith('p2', '1'))
  expect(screen.queryByRole('button', { name: '+ Add to this playlist (Current playlist)' })).toBeNull()
})

test('updates the playlist list after adding from the picker without reloading it', async () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  openSong({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '' } as Song, vi.fn())
  render(<EditSongModal />)
  await userEvent.click(screen.getByText('+ Add to playlist'))

  act(() => {
    useAddToPlaylistModal.getState().onAdded?.({ id: 'p2', slug: 'second', title: 'Second', visibility: 'private', updated_at: '' })
    useAddToPlaylistModal.getState().onClose()
  })

  expect(screen.getByRole('link', { name: 'Second' })).toBeTruthy()
  expect(request).not.toHaveBeenCalled()
})

test('Ctrl+Enter saves the edit, including an uncommitted tag, and is disabled while another modal is open', async () => {
  const patch = vi.fn(async (_url: string, options?: RequestInit) => options?.method === 'PATCH'
    ? new Response('{}', { status: 200 })
    : new Response(JSON.stringify({ song: { tags: ['focus'] } }), { status: 200 }))
  vi.stubGlobal('fetch', patch)
  const update = vi.fn()
  openSong({ id: '1', title: 'Song', author: 'Artist', tags: ['focus'], image_path: '' } as Song, update)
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
  mocks.memberships = [{ id: 'p1', title: 'First playlist', slug: 'first', canRemove: true }, { id: 'p2', title: 'Second playlist', slug: 'second', canRemove: false }]
  mocks.similar = [{ id: '2', playlists: [{ id: 'p3', title: 'Other playlist', slug: 'other' }] }]
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ song: { tags: [] } }), { status: 200 })))
  openSong({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '' } as Song, vi.fn())
  render(<EditSongModal />)
  expect(await screen.findByRole('link', { name: 'First playlist' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Second playlist' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Remove from First playlist' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Remove from Second playlist' })).toBeNull()
  expect((await screen.findByRole('link', { name: 'Other playlist' })).closest('p')?.textContent).toContain('Song #2:')
  expect(screen.getByText(/separate song records/)).toBeTruthy()
})


test('removes only the chosen playlist and keeps the song editable', async () => {
  mocks.memberships = [{ id: 'p1', title: 'First playlist', slug: 'first', canRemove: true }, { id: 'p2', title: 'Second playlist', slug: 'second', canRemove: true }]
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const fetchMock = vi.fn(async (_url: string, options?: RequestInit) => {
    if (options?.method === 'DELETE') {
      mocks.memberships = mocks.memberships.filter(item => item.id !== 'p1');
      return new Response('{}', { status: 200 })
    }

    return new Response(JSON.stringify({ song: { tags: [] } }), { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  openSong({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '' } as Song, vi.fn(), 'p1')
  render(<EditSongModal />)
  await userEvent.click(await screen.findByRole('button', { name: 'Remove from First playlist' }))
  await waitFor(() => expect(screen.queryByRole('link', { name: 'First playlist' })).toBeNull())
  expect(fetchMock).toHaveBeenCalledWith('/api/playlists/p1/songs/1', { method: 'DELETE' })
  expect(screen.getByRole('link', { name: 'Second playlist' })).toBeTruthy()
  expect(screen.queryByText('This is paid song')).toBeNull()
  expect(screen.getByRole('button', { name: /Save/ }).hasAttribute('disabled')).toBe(false)
})

test('keeps membership on a failed removal and allows canceling', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const fetchMock = vi.fn(async (_url: string, options?: RequestInit) => options?.method === 'DELETE'
    ? new Response(JSON.stringify({ error: 'Keep at least one paid track.' }), { status: 409 })
    : new Response(JSON.stringify({ song: { tags: [] } }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  openSong({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '' } as Song, vi.fn())
  render(<EditSongModal />)
  const button = await screen.findByRole('button', { name: 'Remove from Playlist' })
  await userEvent.click(button)
  expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'DELETE')).toHaveLength(0)
  confirm.mockReturnValue(true)
  await userEvent.click(button)
  await waitFor(() => expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'DELETE')).toHaveLength(1))
  expect(screen.getByRole('link', { name: 'Playlist' })).toBeTruthy()
})

test('removing the last playlist leaves the song in the library and requires a playlist before saving', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)

  vi.stubGlobal('fetch', vi.fn(async (_url: string, options?: RequestInit) => {
    if (options?.method === 'DELETE') {
      mocks.memberships = []
      return new Response('{}', { status: 200 })
    }

    return new Response(JSON.stringify({ song: { tags: [] } }), { status: 200 })
  }))

  openSong({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '' } as Song, vi.fn())
  render(<EditSongModal />)
  await userEvent.click(await screen.findByRole('button', { name: 'Remove from Playlist' }))
  expect(await screen.findByText('No playlists yet.')).toBeTruthy()
  expect(screen.getByText('Add this song to a playlist first.')).toBeTruthy()
  expect(screen.getByRole('button', { name: /Save/ }).hasAttribute('disabled')).toBe(true)
})

test('previews a replacement cover before saving', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ song: { tags: [] } }), { status: 200 })))
  openSong({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '' } as Song, vi.fn())
  render(<EditSongModal />)
  const image = new File(['image'], 'cover.png', { type: 'image/png' })
  await userEvent.upload(screen.getByLabelText('Replace cover image (optional)'), image)
  expect((await screen.findByAltText('Song cover preview')).getAttribute('src')).toMatch(/^data:image\/png;base64,/)
})

test('uses the saved global login requirement when updating the playlist row', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, options?: RequestInit) => options?.method === 'PATCH'
    ? new Response(JSON.stringify({ login_restricted: true }), { status: 200 })
    : new Response(JSON.stringify({ song: { tags: [] } }), { status: 200 })))

  const update = vi.fn()
  openSong({ id: '1', title: 'Song', author: 'Artist', tags: [], image_path: '', user_id: 'user1', song_path: '', requires_login: true, login_restricted: true } as Song, update, 'p1')
  render(<EditSongModal />)
  const checkbox = await screen.findByRole('checkbox', { name: /Require login to listen/ })
  await userEvent.click(checkbox)
  await userEvent.click(screen.getByRole('button', { name: /Save/ }))
  await waitFor(() => expect(update).toHaveBeenCalledOnce())
  expect(update.mock.calls[0][0]).toMatchObject({ requires_login: false, login_restricted: true })
})
