import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Song } from '@/types'

const mocks = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {} }) }))
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { error: mocks.error }) }))

import useOnPlay from '@/hooks/useOnPlay'
import usePlayer from '@/hooks/usePlayer'

const makeSong = (id: number) => ({ id: String(id), title: `Song ${id}`, author: 'Artist', user_id: 'owner', song_path: '', image_path: '' } as Song)

afterEach(() => {
  cleanup();
  usePlayer.getState().reset();
  vi.unstubAllGlobals();
  vi.clearAllMocks()
})

test('checks a large queue in parallel while preserving its original order', async () => {
  const songs = Array.from({ length: 1001 }, (_, index) => makeSong(index + 1))
  const finish: (() => void)[] = []
  const request = vi.fn((_url: string, options: RequestInit) => new Promise<Response>(resolve => {
    const { ids } = JSON.parse(String(options.body)) as { ids: string[] }
    finish.push(() => resolve(new Response(JSON.stringify({ access: Object.fromEntries(ids.map(id => [id, { can_play: true }])) }), { status: 200 })))
  }))
  vi.stubGlobal('fetch', request)
  const { result } = renderHook(() => useOnPlay(songs, undefined, 'playlist'))
  let playback!: Promise<void>
  act(() => { playback = result.current('1') })
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3))
  finish.reverse().forEach(resolve => resolve())
  await act(async () => { await playback })
  expect(usePlayer.getState().ids).toEqual(songs.map(song => song.id))
  expect(usePlayer.getState().activeId).toBe('1')
  expect(usePlayer.getState().sourcePlaylistId).toBe('playlist')
})

test('choosing the current song cancels an older pending playback request', async () => {
  const songs = [makeSong(1), makeSong(2)]
  usePlayer.getState().startPlayback('1', songs)
  const playerState = usePlayer.getState()
  if (playerState.isLoading === true) playerState.setIsLoading(false)
  let signal!: AbortSignal

  vi.stubGlobal('fetch', vi.fn((_url: string, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
    signal = options.signal as AbortSignal
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })))

  const { result } = renderHook(() => useOnPlay(songs))
  let previous!: Promise<void>
  act(() => { previous = result.current('2') })
  await act(async () => {
    await result.current('1');
    await previous
  })
  expect(signal.aborted).toBe(true)
  expect(usePlayer.getState().activeId).toBe('1')
  expect(mocks.error).not.toHaveBeenCalled()
})

test('opening a song link selects the accessible song paused', async () => {
  const songs = [makeSong(1)]
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ access: { '1': { can_play: true } } }))))
  const { result } = renderHook(() => useOnPlay(songs, undefined, 'playlist'))

  await act(async () => { await result.current('1', false) })

  expect(usePlayer.getState()).toMatchObject({
    activeId: '1',
    isPlaying: false,
    isLoading: false,
    playbackCommand: 'pause',
  })
})

test('a late song access response cannot start playback after the page is left', async () => {
  let finish!: (response: Response) => void
  const request = vi.fn((_url: string, _options: RequestInit) => new Promise<Response>(resolve => { finish = resolve }))
  vi.stubGlobal('fetch', request)
  const { result } = renderHook(() => useOnPlay([makeSong(1)]))
  let pending!: Promise<void>
  act(() => { pending = result.current('1') })

  await act(async () => {
    window.dispatchEvent(new Event('pagehide'))
    finish(new Response(JSON.stringify({ access: { '1': { can_play: true } } })))
    await pending
  })

  expect(request.mock.calls[0][1].signal?.aborted).toBe(true)
  expect(usePlayer.getState().activeId).toBeUndefined()
  expect(mocks.error).not.toHaveBeenCalled()
})
