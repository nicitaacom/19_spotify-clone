import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('songId=307') }))

import EmbedClient from '@/app/embed/EmbedClient'

const HOUR_MS = 3600 * 1000
const notSupported = () => Object.assign(new Error('no supported source was found.'), { name: 'NotSupportedError', code: 9 })

// each /play request signs a new address: audio-1, audio-2, ...
class FakeAudio {
  static last: FakeAudio
  static played: { src: string; at: number }[] = []
  static expired = new Set<string>()
  currentTime = 0
  paused = true
  ended = false
  error: { code: number; message: string } | null = null
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  private address = ''

  constructor() {
    FakeAudio.last = this
  }

  get src() {
    return this.address
  }

  set src(value: string) {
    this.address = value
    this.currentTime = 0
  }

  async play() {
    this.paused = false

    if (FakeAudio.expired.has(this.address)) {
      this.paused = true
      throw notSupported()
    }

    FakeAudio.played.push({ src: this.address, at: this.currentTime })
  }

  pause() {
    this.paused = true
  }
}

let now = 0
let addresses = 0
const jsonResponse = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

const openPill = async () => {
  render(<EmbedClient />)
  await screen.findByText('Artist — Song')
  await waitFor(() => expect(addresses).toBe(1))
}

const clickPlay = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^(play|pause)$/i }))
  })
}

beforeEach(() => {
  now = 1_000_000
  addresses = 0
  FakeAudio.played = []
  FakeAudio.expired = new Set()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.stubGlobal('Audio', FakeAudio)

  vi.stubGlobal('fetch', vi.fn(async (address: string) => {
    if (!address.endsWith('/play')) return jsonResponse({ song: { title: 'Song', author: 'Artist', href: '' } })
    addresses += 1
    return jsonResponse({ url: `https://storage.test/audio-${addresses}`, expires_at: now + HOUR_MS })
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('a fresh address plays with no 2nd request', async () => {
  await openPill()
  await clickPlay()
  expect(FakeAudio.played).toEqual([{ src: 'https://storage.test/audio-1', at: 0 }])
  expect(addresses).toBe(1)
})

test('a pill open for 2 hours asks for a new address before it plays', async () => {
  await openPill()
  FakeAudio.expired.add('https://storage.test/audio-1')
  now += 2 * HOUR_MS
  await clickPlay()
  expect(FakeAudio.played).toEqual([{ src: 'https://storage.test/audio-2', at: 0 }])
  expect(screen.queryByText(/NotSupportedError/)).toBeNull()
})

test('a song paused for 2 hours goes on from the same second', async () => {
  await openPill()
  await clickPlay()
  FakeAudio.last.currentTime = 95
  await clickPlay()
  now += 2 * HOUR_MS
  await clickPlay()
  expect(FakeAudio.played.at(-1)).toEqual({ src: 'https://storage.test/audio-2', at: 95 })
})

test('an address that expires in the middle of a song is renewed at the same second', async () => {
  await openPill()
  await clickPlay()
  FakeAudio.last.currentTime = 3700
  now += HOUR_MS + 1
  await act(async () => FakeAudio.last.onerror?.())
  expect(FakeAudio.played.at(-1)).toEqual({ src: 'https://storage.test/audio-2', at: 3700 })
  expect(addresses).toBe(2)
})

test('a failed play shows the error and the next click uses a new address', async () => {
  await openPill()
  FakeAudio.expired.add('https://storage.test/audio-1')
  await clickPlay()
  expect(screen.getByText(/NotSupportedError/)).toBeTruthy()
  await clickPlay()
  expect(FakeAudio.played).toEqual([{ src: 'https://storage.test/audio-2', at: 0 }])
  expect(screen.queryByText(/NotSupportedError/)).toBeNull()
})

test('a click while the new address is on the way stops the start', async () => {
  await openPill()
  now += 2 * HOUR_MS
  let answer: (response: Response) => void = () => {}
  vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>(resolve => { answer = resolve }))
  await clickPlay()
  await clickPlay()
  await act(async () => answer(jsonResponse({ url: 'https://storage.test/late', expires_at: now + HOUR_MS })))
  expect(FakeAudio.played).toEqual([])
})
