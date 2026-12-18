import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PlaylistDetail, Song } from '@/types'

const fixtures = vi.hoisted(() => ({ search: vi.fn(), confirm: vi.fn(), refresh: vi.fn(), add: vi.fn(), play: vi.fn(), currentPlaylist: null as { id: string; title: string; slug: string } | null }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: fixtures.refresh }), usePathname: () => '/'  }))
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/actions/searchSongsAndPlaylistsAction', () => ({ default: fixtures.search }))
vi.mock('@/hooks/useSearchModal', () => ({ default: () => ({ isOpen: true, onClose() {} }) }))
vi.mock('@/hooks/useDebounce', () => ({ default: (value: string) => value }))
vi.mock('@/hooks/useOnPlay', () => ({ default: () => fixtures.play }))
vi.mock('@/hooks/useOwnerStore', () => ({ default: () => ({ isOwner: true }) }))
vi.mock('@/libs/addSongToPlaylist', () => ({ addSongToPlaylist: fixtures.add }))
vi.mock('@/hooks/useCurrentPlaylist', () => ({ useCurrentPlaylist: () => fixtures.currentPlaylist }))
vi.mock('@/app/providers/UserProvider', () => ({ useUser: () => ({ user: { id: 'owner' } }) }))
vi.mock('@/hooks/useIsIframeAuth', () => ({ default: () => false }))
vi.mock('@/store/modals/useAreYouSureModals', () => ({ useAreYouSureModals: Object.assign(() => ({ openModal: fixtures.confirm }), { getState: () => ({ openModal: fixtures.confirm }) }) }))
vi.mock('@/components/Modal', () => ({ default: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => isOpen ? <div>{children}</div> : null }))
vi.mock('@/components/MediaItem', () => ({ default: ({ data }: { data: Song }) => <span>{data.title}</span> }))
vi.mock('@/components/LikeButton', () => ({ default: () => null }))
vi.mock('@/components/AddToPlaylistButton', () => ({ default: () => null }))
vi.mock('@/components/DownloadSongButton', () => ({ default: () => null }))
vi.mock('@/components/EmbedSnippet', () => ({ default: () => null }))
vi.mock('@/components/SupportLink', () => ({ default: () => null }))
vi.mock('@/app/(site)/playlists/components/PlaylistEditor', () => ({ default: () => null }))
vi.mock('@/app/(site)/playlists/components/PlaylistPurchasePanel', () => ({ default: () => null }))

import Library from '@/components/Library'
import SearchCtrlKModal from '@/components/SearchCtrlKModal'
import DeleteSongButton from '@/components/DeleteSongButton'
import useDeletedSongs from '@/hooks/useDeletedSongs'
import usePlayer from '@/hooks/usePlayer'
import useEditSongModal from '@/hooks/useEditSongModal'
import PlaylistDetailContent from '@/app/(site)/playlists/components/PlaylistDetailContent'

const song = { id: '17', title: 'Target song', author: 'Artist', user_id: 'owner', song_path: '', image_path: '', tags: [] } as Song
const other = { id: '18', title: 'Other song', author: 'Artist', user_id: 'owner', song_path: '', image_path: '', tags: [] } as Song

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  fixtures.currentPlaylist = null
  useDeletedSongs.setState({ ids: new Set() })
  usePlayer.getState().reset()
  window.history.replaceState(null, '', '/')
})

test('a playlist song link selects the song paused once on a fresh history entry', () => {
  const playlist = { id: 'p1', title: 'Playlist', slug: 'playlist', songs: [{ song_id: song.id, song, position: 0 }] } as unknown as PlaylistDetail
  window.history.replaceState(null, '', '/playlists/playlist?songId=17')
  const detail = <PlaylistDetailContent canManage={false} viewerId={null} playlist={playlist} songId={song.id} />
  const view = render(detail)
  expect(fixtures.play).toHaveBeenCalledExactlyOnceWith(song.id, false)
  view.unmount()

  render(detail)
  expect(fixtures.play).toHaveBeenCalledTimes(1)
})

test('a full reload does not start the song from the saved playlist address', () => {
  const playlist = { id: 'p1', title: 'Playlist', slug: 'playlist', songs: [{ song_id: song.id, song, position: 0 }] } as unknown as PlaylistDetail
  window.history.replaceState(null, '', '/playlists/playlist?songId=17')

  vi.spyOn(window.performance, 'getEntriesByType').mockReturnValue([
    { type: 'reload', name: window.location.href } as PerformanceNavigationTiming,
  ])

  render(<PlaylistDetailContent canManage={false} viewerId={null} playlist={playlist} songId={song.id} />)

  expect(fixtures.play).not.toHaveBeenCalled()
})

test('a song added to the address during playback does not play from that address on remount', () => {
  const playlist = { id: 'p1', title: 'Playlist', slug: 'playlist', songs: [{ song_id: song.id, song, position: 0 }] } as unknown as PlaylistDetail
  window.history.replaceState(null, '', '/playlists/playlist')
  usePlayer.getState().startPlayback(song.id, [song], playlist.id)
  const view = render(<PlaylistDetailContent canManage={false} viewerId={null} playlist={playlist} />)
  expect(window.location.search).toBe('?songId=17')
  view.unmount()

  usePlayer.getState().reset()
  render(<PlaylistDetailContent canManage={false} viewerId={null} playlist={playlist} songId={song.id} />)
  expect(fixtures.play).not.toHaveBeenCalled()
})

test('a site admin can delete a playlist without edit access', () => {
  const playlist = { id: 'p1', title: 'Playlist', slug: 'playlist', songs: [] } as unknown as PlaylistDetail
  const { rerender } = render(<PlaylistDetailContent canManage={false} viewerId="listener" playlist={playlist} />)
  expect(screen.queryByRole('button', { name: 'Delete playlist' })).toBeNull()

  rerender(<PlaylistDetailContent canManage={false} canDelete viewerId="admin" playlist={playlist} />)
  expect(screen.getByRole('button', { name: 'Delete playlist' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Edit playlist' })).toBeNull()
})

test('playlist trash removes only the membership and keeps the song in the library and search', async () => {
  const confirm = vi.fn().mockReturnValue(true)
  vi.stubGlobal('confirm', confirm)
  fixtures.search.mockResolvedValue({ songs: [song, other], playlists: [], songPlaylists: {} })
  const request = vi.fn(async () => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', request)
  const playlist = { id: 'p1', title: 'Playlist', slug: 'playlist', songs: [
    {
      song_id: song.id,
      song,
      position: 0
    }, {
      song_id: other.id,
      song: other,
      position: 1
    },
  ] } as unknown as PlaylistDetail
  usePlayer.getState().startPlayback(song.id, [song, other], playlist.id)
  render(<><aside><Library songs={[song, other]} /></aside><main><PlaylistDetailContent canManage viewerId="owner" playlist={playlist} /></main><SearchCtrlKModal isOwner /></>)
  fireEvent.change(screen.getByPlaceholderText('Search songs, tags and playlists...'), { target: { value: 'target' } })
  await screen.findByText('Songs')
  expect(screen.getAllByText('Target song')).toHaveLength(3)
  await userEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Remove Target song from playlist' }))
  await waitFor(() => expect(within(screen.getByRole('main')).queryByText('Target song')).toBeNull())
  expect(confirm).toHaveBeenCalledWith('Remove "Target song" from this playlist? The song will remain in the library and other playlists.')
  expect(request).toHaveBeenCalledWith('/api/playlists/p1/songs/17', { method: 'DELETE' })
  expect(request).not.toHaveBeenCalledWith('/api/songs/17/delete', expect.anything())
  expect(within(screen.getByRole('complementary')).getByText('Target song')).toBeTruthy()
  expect(screen.getAllByText('Target song')).toHaveLength(2)
  expect(useDeletedSongs.getState().ids.has('17')).toBe(false)
  expect(usePlayer.getState().activeId).toBe('17')
  expect(usePlayer.getState().ids).toEqual(['18'])
  expect(screen.getAllByText('Other song')).toHaveLength(3)
})

test('cancelling or failing playlist removal keeps the song in the playlist', async () => {
  const confirm = vi.fn().mockReturnValue(false)
  vi.stubGlobal('confirm', confirm)
  const request = vi.fn(async () => new Response('failed', { status: 500 }))
  vi.stubGlobal('fetch', request)
  const playlist = { id: 'p1', title: 'Playlist', slug: 'playlist', songs: [
    {
      song_id: song.id,
      song,
      position: 0
    },
  ] } as unknown as PlaylistDetail
  render(<PlaylistDetailContent canManage viewerId="owner" playlist={playlist} />)
  const remove = screen.getByRole('button', { name: 'Remove Target song from playlist' })
  await userEvent.click(remove)
  expect(request).not.toHaveBeenCalled()
  expect(screen.getByText('Target song')).toBeTruthy()
  confirm.mockReturnValue(true)
  await userEvent.click(remove)
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/playlists/p1/songs/17', { method: 'DELETE' }))
  expect(screen.getByText('Target song')).toBeTruthy()
  expect(useDeletedSongs.getState().ids.has('17')).toBe(false)
})

test('playlist permanent delete uses the song confirmation and permanent deletion endpoint', async () => {
  fixtures.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const request = vi.fn(async () => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', request)
  const playlist = { id: 'p1', title: 'Playlist', slug: 'playlist', songs: [
    {
      song_id: song.id,
      song,
      position: 0
    },
  ] } as unknown as PlaylistDetail
  render(<PlaylistDetailContent canManage viewerId="owner" playlist={playlist} />)
  expect(screen.getByRole('button', { name: 'Remove Target song from playlist' })).toBeTruthy()
  const removeIcon = screen.getByRole('button', { name: 'Remove Target song from playlist' }).querySelector('svg')
  expect(removeIcon?.getAttribute('viewBox')).toBe('0 0 24 24')
  expect(removeIcon?.getAttribute('preserveAspectRatio')).toBeNull()
  expect(removeIcon?.getAttribute('width')).toBe(removeIcon?.getAttribute('height'))
  const deleteButton = screen.getByRole('button', { name: 'Permanently delete Target song' })
  await userEvent.click(deleteButton)
  expect(fixtures.confirm).toHaveBeenCalledWith('areYouSureDeleteSong', { title: 'Target song' })
  expect(request).not.toHaveBeenCalled()
  await userEvent.click(deleteButton)
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/songs/17/delete', { method: 'DELETE' }))
  await waitFor(() => expect(screen.queryByText('Target song')).toBeNull())
  expect(useDeletedSongs.getState().ids.has('17')).toBe(true)
})

test('paid playlist tracks have a play control that invokes the existing access-aware handler', async () => {
  const paidSong = { ...other, is_paid: true, can_play: false }
  const playlist = { id: 'p1', title: 'Playlist', slug: 'playlist', songs: [
    {
      song_id: song.id,
      song,
      position: 0
    },
    {
      song_id: paidSong.id,
      song: paidSong,
      position: 1
    },
  ] } as unknown as PlaylistDetail
  render(<PlaylistDetailContent canManage viewerId="owner" playlist={playlist} />)
  expect(screen.queryByRole('button', { name: 'Play Target song' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Play Other song' }))
  expect(fixtures.play).toHaveBeenCalledWith('18')
  act(() => { usePlayer.setState({ activeId: '18', isPlaying: true }) })
  expect(screen.getByRole('button', { name: 'Pause Other song' })).toBeTruthy()
})

test('a successful deletion removes a song from the sidebar and ignores an older in-flight search', async () => {
  fixtures.confirm.mockResolvedValue(true)
  let finishSearch!: (value: unknown) => void
  fixtures.search.mockReturnValue(new Promise(resolve => { finishSearch = resolve }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
  render(<><aside><Library songs={[song, other]} /></aside><SearchCtrlKModal isOwner /><DeleteSongButton song={song} /></>)
  fireEvent.change(screen.getByPlaceholderText('Search songs, tags and playlists...'), { target: { value: 'target' } })
  await waitFor(() => expect(fixtures.search).toHaveBeenCalled())
  expect(within(screen.getByRole('complementary')).getByText('Target song')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Delete Target song' }))
  await waitFor(() => expect(within(screen.getByRole('complementary')).queryByText('Target song')).toBeNull())
  expect(within(screen.getByRole('complementary')).getByText('Other song')).toBeTruthy()
  finishSearch({ songs: [song, other], playlists: [], songPlaylists: {} })
  await screen.findByText('Songs')
  expect(screen.queryByText('Target song')).toBeNull()
  expect(screen.getAllByText('Other song')).toHaveLength(2)
})

test('a failed deletion keeps the song in the sidebar', async () => {
  fixtures.confirm.mockResolvedValue(true)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('failed', { status: 500 })))
  render(<><aside><Library songs={[song]} /></aside><DeleteSongButton song={song} /></>)
  await userEvent.click(screen.getByRole('button', { name: 'Delete Target song' }))
  expect(within(screen.getByRole('complementary')).getByText('Target song')).toBeTruthy()
  expect(useDeletedSongs.getState().ids.size).toBe(0)
})

test('search asks for native confirmation and deletes only after OK', async () => {
  fixtures.search.mockResolvedValue({ songs: [song, other], playlists: [], songPlaylists: {} })
  const request = vi.fn(async () => new Response('{}', { status: 200 }))
  const confirm = vi.fn().mockReturnValue(false)
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('confirm', confirm)
  render(<SearchCtrlKModal isOwner />)
  fireEvent.change(screen.getByPlaceholderText('Search songs, tags and playlists...'), { target: { value: 'target' } })
  await userEvent.click(await screen.findByRole('button', { name: 'Delete Target song' }))
  expect(confirm).toHaveBeenCalledWith('Permanently delete "Target song"? It will be removed from all playlists.')
  expect(request).not.toHaveBeenCalled()
  expect(screen.getByText('Target song')).toBeTruthy()
  confirm.mockReturnValue(true)
  await userEvent.click(screen.getByRole('button', { name: 'Delete Target song' }))
  await waitFor(() => expect(screen.queryByText('Target song')).toBeNull())
  expect(fixtures.confirm).not.toHaveBeenCalled()
  expect(request).toHaveBeenCalledWith('/api/songs/17/delete', { method: 'DELETE' })
  expect(screen.queryByText('Target song')).toBeNull()
  expect(screen.getByText('Other song')).toBeTruthy()
})

test('search keeps the song if deletion fails after confirmation', async () => {
  fixtures.search.mockResolvedValue({ songs: [song], playlists: [], songPlaylists: {} })
  vi.stubGlobal('confirm', vi.fn().mockReturnValue(true))
  vi.stubGlobal('fetch', vi.fn(async () => new Response('failed', { status: 500 })))
  render(<SearchCtrlKModal isOwner />)
  fireEvent.change(screen.getByPlaceholderText('Search songs, tags and playlists...'), { target: { value: 'target' } })
  await userEvent.click(await screen.findByRole('button', { name: 'Delete Target song' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Delete Target song' }).hasAttribute('disabled')).toBe(false))
  expect(fixtures.confirm).not.toHaveBeenCalled()
  expect(screen.getByText('Target song')).toBeTruthy()
})


test('adds a search result to the current playlist and hides the action once added', async () => {
  fixtures.currentPlaylist = { id: 'p1', title: 'Current playlist', slug: 'current' }
  fixtures.search.mockResolvedValue({ songs: [song], playlists: [], songPlaylists: {} })
  fixtures.add.mockResolvedValue(undefined)
  render(<SearchCtrlKModal isOwner />)
  fireEvent.change(screen.getByPlaceholderText('Search songs, tags and playlists...'), { target: { value: 'target' } })
  const button = await screen.findByRole('button', { name: 'Add Target song to Current playlist' })
  await userEvent.click(button)
  expect(fixtures.add).toHaveBeenCalledWith('p1', '17')
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Add Target song to Current playlist' })).toBeNull())
  expect(fixtures.refresh).toHaveBeenCalled()
})

test('playlist rows show login requirements independently of payment and update after editing', async () => {
  const paidSong = { ...other, is_paid: true, can_play: true, login_restricted: true }
  const playlist = { id: 'p1', title: 'Playlist', slug: 'playlist', songs: [
    {
      song_id: song.id,
      song: { ...song, can_play: true },
      position: 0
    },
    {
      song_id: paidSong.id,
      song: paidSong,
      position: 1
    },
  ] } as unknown as PlaylistDetail
  render(<PlaylistDetailContent canManage viewerId="owner" playlist={playlist} />)
  const paidRow = screen.getByRole('button', { name: 'Edit Other song' }).closest('.group') as HTMLElement
  expect(within(paidRow).getByLabelText('UNLOCKED - ADMIN')).toBeTruthy()
  expect(within(paidRow).getByLabelText('Sign-in required to listen')).toBeTruthy()
  const freeRow = screen.getByRole('button', { name: 'Edit Target song' }).closest('.group') as HTMLElement
  expect(within(freeRow).queryByLabelText('Sign-in required to listen')).toBeNull()
  await userEvent.click(within(freeRow).getByRole('button', { name: 'Edit Target song' }))
  act(() => useEditSongModal.getState().onUpdate?.({ ...song, can_play: true, requires_login: true, login_restricted: true }))
  expect(within(freeRow).getByLabelText('Sign-in required to listen')).toBeTruthy()
  act(() => useEditSongModal.getState().onUpdate?.({ ...song, can_play: true, requires_login: false, login_restricted: false }))
  expect(within(freeRow).queryByLabelText('Sign-in required to listen')).toBeNull()
})
