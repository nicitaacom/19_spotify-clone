import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import SearchCtrlKModal from '@/components/SearchCtrlKModal'
import { useHotkey } from '@/hooks/useHotkey'
import useSearchModal from '@/hooks/useSearchModal'
import usePlayer from '@/hooks/usePlayer'
import type { Song } from '@/types'

const { search, play } = vi.hoisted(() => ({ search: vi.fn(), play: vi.fn() }))
vi.mock('@/actions/searchSongsAndPlaylistsAction', () => ({ default: search }))
vi.mock('@/libs/supabaseClient', () => ({ default: {} }))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({}) }))
vi.mock('@/app/providers/UserProvider', () => ({ useUser: () => ({ user: null }) }))
vi.mock('@/hooks/useOnPlay', () => ({ default: () => play }))
vi.mock('@/hooks/useCurrentPlaylist', () => ({ useCurrentPlaylist: () => null }))

const CTRL: Array<'ctrl'> = ['ctrl']

function Shortcut({ onPress }: { onPress: () => void }) {
  useHotkey({ hotkey: 'k', modifiers: CTRL, onKeyPressFn: onPress })
  return <input aria-label="Search" />
}

afterEach(() => {
  cleanup()
  usePlayer.getState().reset()
  useSearchModal.getState().onClose()
  search.mockReset()
  play.mockClear()
  vi.useRealTimers()
})

test('matches the physical K key with a non-English layout and prevents browser search', () => {
  const onPress = vi.fn()
  const { getByLabelText } = render(<Shortcut onPress={onPress} />)
  const event = new KeyboardEvent('keydown', { key: 'л', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true })
  getByLabelText('Search').dispatchEvent(event)
  expect(onPress).toHaveBeenCalledOnce()
  expect(event.defaultPrevented).toBe(true)
  fireEvent.keyDown(document, { key: 'k', code: 'KeyL', ctrlKey: true })
  expect(onPress).toHaveBeenCalledOnce()
})

test('focuses the search input each time Ctrl+K opens the dialog', async () => {
  render(<><Shortcut onPress={useSearchModal.getState().onOpen} /><SearchCtrlKModal isOwner={false} /></>)
  const opener = screen.getByLabelText('Search')
  const shortcut = { key: 'k', code: 'KeyK', ctrlKey: true }
  opener.focus()
  fireEvent.keyDown(opener, shortcut)
  const input = screen.getByPlaceholderText('Search songs, tags and playlists...')
  expect(document.activeElement).toBe(input)

  act(() => useSearchModal.getState().onClose())
  await waitFor(() => expect(input.isConnected).toBe(false))
  opener.focus()
  fireEvent.keyDown(opener, shortcut)
  expect(document.activeElement).toBe(screen.getByPlaceholderText('Search songs, tags and playlists...'))
})

const advanceDebounce = () => act(async () => { vi.advanceTimersByTime(500) })
const emptyResults = { songs: [] as Song[], playlists: [], songPlaylists: {} }

function openSearch(isOwner = false) {
  vi.useFakeTimers()
  useSearchModal.getState().onOpen()
  render(<SearchCtrlKModal isOwner={isOwner} />)
  return screen.getByPlaceholderText('Search songs, tags and playlists...')
}

test('shows the review link in mobile search for admins', () => {
  openSearch(true)
  expect(screen.queryByRole('link', { name: 'Suggest a song' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Song Suggestions' }).getAttribute('href')).toBe('/song-suggestions')
})

test('shows the sign-in entry point in mobile search for signed-out visitors', () => {
  openSearch()
  expect(screen.getByRole('link', { name: 'Song Suggestions' }).getAttribute('href')).toBe('/song-suggestions')
})

test('shows loading throughout the debounce and request before rendering matching songs', async () => {
  const input = openSearch()
  let finishSearch!: (results: typeof emptyResults) => void
  search.mockReturnValueOnce(new Promise<typeof emptyResults>(resolve => { finishSearch = resolve }))

  fireEvent.change(input, { target: { value: 'easy' } })
  expect(screen.getByRole('status').textContent).toContain('Searching…')
  expect(search).not.toHaveBeenCalled()

  await advanceDebounce()
  expect(search).toHaveBeenCalledExactlyOnceWith('easy')
  expect(screen.getByRole('status').textContent).toContain('Searching…')

  const song: Song = { id: '17', title: 'Easy Man', author: 'Damma Beatz', user_id: 'author', song_path: '', image_path: '' }
  await act(async () => { finishSearch({ ...emptyResults, songs: [song] }) })
  expect(screen.getByText('Easy Man')).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
})

test('shows an empty state only when the latest request completes with no matches', async () => {
  const input = openSearch()
  let finishOldSearch!: (results: typeof emptyResults) => void
  let finishCurrentSearch!: (results: typeof emptyResults) => void

  search
    .mockReturnValueOnce(new Promise<typeof emptyResults>(resolve => { finishOldSearch = resolve }))
    .mockReturnValueOnce(new Promise<typeof emptyResults>(resolve => { finishCurrentSearch = resolve }))

  fireEvent.change(input, { target: { value: 'easy' } })
  await advanceDebounce()
  fireEvent.change(input, { target: { value: 'easy man' } })
  await act(async () => { finishOldSearch(emptyResults) })
  expect(screen.getByRole('status').textContent).toContain('Searching…')

  await advanceDebounce()
  expect(search).toHaveBeenLastCalledWith('easy man')
  expect(screen.getByRole('status').textContent).toContain('Searching…')
  await act(async () => { finishCurrentSearch(emptyResults) })
  expect(screen.getByRole('status').textContent).toBe('No results found.')
})

test('keeps the newest search results when an older request finishes last', async () => {
  const input = openSearch()
  let finishOld!: (results: typeof emptyResults) => void
  let finishNew!: (results: typeof emptyResults) => void

  search
    .mockReturnValueOnce(new Promise<typeof emptyResults>(resolve => { finishOld = resolve }))
    .mockReturnValueOnce(new Promise<typeof emptyResults>(resolve => { finishNew = resolve }))

  const oldSong: Song = { id: '17', title: 'Old result', author: 'Artist', user_id: 'author', song_path: '', image_path: '' }
  const newSong: Song = { ...oldSong, id: '18', title: 'New result' }

  fireEvent.change(input, { target: { value: 'old' } })
  await advanceDebounce()
  fireEvent.change(input, { target: { value: 'new' } })
  await advanceDebounce()
  expect(search).toHaveBeenCalledTimes(2)
  await act(async () => { finishNew({ ...emptyResults, songs: [newSong] }) })
  expect(screen.getByText('New result')).toBeTruthy()
  await act(async () => { finishOld({ ...emptyResults, songs: [oldSong] }) })
  expect(screen.getByText('New result')).toBeTruthy()
  expect(screen.queryByText('Old result')).toBeNull()
  expect(search).toHaveBeenCalledTimes(2)
})

test('search offers a playback button and keeps the playlist link separate', async () => {
  const input = openSearch()
  const song: Song = { id: '17', title: 'Naomi', author: 'Artist', user_id: 'author', song_path: '', image_path: '' }
  search.mockResolvedValueOnce({ ...emptyResults, songs: [song], songPlaylists: { '17': [{ id: '2', slug: 'mix', title: 'Mix' }] } })
  fireEvent.change(input, { target: { value: 'naomi' } })
  await advanceDebounce()

  expect(screen.queryByRole('link', { name: 'Naomi' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Play Naomi' }))
  expect(play).toHaveBeenCalledExactlyOnceWith('17')
  const playlist = screen.getByRole('link', { name: 'Mix' })
  expect(playlist.getAttribute('href')).toBe('/playlists/mix')
  playlist.addEventListener('click', event => event.preventDefault())
  fireEvent.click(playlist)
  expect(play).toHaveBeenCalledOnce()
})

test('only the playing search result shows the pause icon and label', async () => {
  const input = openSearch()
  const song: Song = { id: '17', title: 'Deep End', author: 'Artist', user_id: 'author', song_path: '', image_path: '' }
  const other = { ...song, id: '18', title: 'Deep Blue' }
  search.mockResolvedValueOnce({ ...emptyResults, songs: [song, other] })
  fireEvent.change(input, { target: { value: 'deep' } })
  await advanceDebounce()

  const button = (name: string) => screen.getByRole('button', { name })
  const icon = (name: string) => button(name).nextElementSibling?.querySelector('span[aria-hidden] svg')?.innerHTML
  const playIcon = icon('Play Deep End')
  expect(playIcon).toBeTruthy()
  act(() => usePlayer.setState({ activeId: song.id, isPlaying: true }))
  const pauseIcon = icon('Pause Deep End')
  expect(pauseIcon).toBeTruthy()
  expect(pauseIcon).not.toBe(playIcon)
  expect(icon('Play Deep Blue')).toBe(playIcon)
  fireEvent.click(button('Pause Deep End'))
  expect(play).toHaveBeenCalledExactlyOnceWith(song.id)

  act(() => {
    const playerState = usePlayer.getState()
    if (playerState.isPlaying === true) playerState.setIsPlaying(false)
  })

  expect(icon('Play Deep End')).toBe(playIcon)
  act(() => usePlayer.setState({ activeId: other.id, isPlaying: true }))
  expect(icon('Pause Deep Blue')).toBe(pauseIcon)
  expect(icon('Play Deep End')).toBe(playIcon)
})

test('ends loading on a search error and treats whitespace as an empty query', async () => {
  const input = openSearch()
  search.mockRejectedValueOnce(new Error('Search failed.'))

  fireEvent.change(input, { target: { value: '   ' } })
  await advanceDebounce()
  expect(search).not.toHaveBeenCalled()
  expect(screen.queryByRole('status')).toBeNull()

  fireEvent.change(input, { target: { value: 'easy' } })
  await advanceDebounce()
  expect(screen.getByRole('alert').textContent).toBe('Error: Search failed.')
  expect(screen.queryByRole('status')).toBeNull()

  fireEvent.change(input, { target: { value: '' } })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('status')).toBeNull()
})
