import React, { useEffect, useRef } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const fixture = vi.hoisted(() => ({
  uploads: [] as FormData[], queries: [] as string[], replace: false, localized: false, translate: false,
  pathname: '/playlists/test', translationGate: null as Promise<void> | null, audioGate: null as Promise<void> | null,
  translations: 0, audioPreparations: 0, translationSignal: undefined as AbortSignal | undefined,
}))
vi.mock('next/navigation', () => ({ usePathname: () => fixture.pathname, useRouter: () => ({ refresh() {}, replace() {} }) }))
vi.mock('next/image', () => ({ default: () => null }))
vi.mock('@/app/providers/UserProvider', () => ({ useUser: () => ({ user: { id: 'test-user' }, subscription: null }) }))
vi.mock('@/hooks/useVerifyHuman', () => ({ useVerifyHuman: () => ({ isVerified: true, resetTurnstileFn() {}, shouldRenderChallenge: false }) }))

vi.mock('@/libs/fetchBilingualSongTags', () => ({ fetchBilingualSongTags: async (tags: string[], signal?: AbortSignal) => {
  fixture.translations++
  fixture.translationSignal = signal
  if (fixture.translationGate) await fixture.translationGate
  return fixture.translate ? [...tags, ...tags.slice(0, 64 - tags.length).map((_, index) => `метка${index}`)] : tags
} }))

vi.mock('@/libs/songUpload', async importOriginal => {
  const source = await importOriginal<typeof import('@/libs/songUpload')>()
  return { ...source, prepareSongUpload: async (...args: Parameters<typeof source.prepareSongUpload>) => {
    fixture.audioPreparations++

    if (fixture.audioGate) {
      args[3]?.(166 * 1024 * 1024, 41 * 1024 * 1024)
      args[2]?.(5)
      await fixture.audioGate
    }

    return source.prepareSongUpload(...args)
  } }
})

vi.mock('@/libs/droppedFileKind', async importOriginal => ({ ...(await importOriginal<typeof import('@/libs/droppedFileKind')>()), coverTypeToStamp: () => null }))
vi.mock('music-metadata', () => ({ parseBlob: async () => ({ common: {}, format: { duration: 193 } }) }))

vi.mock('@/libs/supabaseClient', () => ({ default: { auth: { getSession: async () => ({ data: { session: { access_token: 'test-token' } }, error: null }) }, from(table: string) {
  fixture.queries.push(table)
  const rows = table === '19_playlists' ? [{ id: 'p1', slug: 'test', title: 'Test', updated_at: '', visibility: 'private' }]
    : table === '19_playlist_songs' ? Array.from({ length: 11 }, (_, i) => ({ song_id: i + 1, created_at: `2026-01-${String(20-i).padStart(2, '0')}` }))
    : Array.from({ length: 11 }, (_, i) => {
      let tags: string[]

      if (fixture.localized) {
        if (i < 3) tags = ['focus', 'концентрация', 'work']
        else if (i === 3) tags = ['focus', 'концентрация']
        else tags = []
      } else if (i < 8) tags = ['new' + i]
      else {
        const uploadThreshold = fixture.replace ? 2 : 1
        const firstTag = fixture.uploads.length >= uploadThreshold ? 'rare' : 'older'
        tags = [firstTag, 'common']
      }

      return { id: i + 1, tags }
    })
  const builder = { select: () => builder, eq: () => builder, order: () => builder, range: () => Promise.resolve({ data: rows, error: null }), in: () => Promise.resolve({ data: rows, error: null }), then: (resolve: (value: unknown) => void) => Promise.resolve({ data: rows, error: null }).then(resolve) }
  return builder
} } }))

vi.mock('@/components/Modal', () => ({ default: function TestModal({ isOpen, onChange, onExitComplete, children, title, titleAside }: { isOpen: boolean; onChange: (open: boolean) => void; onExitComplete?: () => void; children: React.ReactNode; title: string; titleAside?: React.ReactNode }) {
  const exitRef = useRef(onExitComplete)
  exitRef.current = onExitComplete
  useEffect(() => { if (!isOpen) exitRef.current?.() }, [isOpen])
  return isOpen ? <div role="dialog" aria-label={title}><header><h2>{title}</h2>{titleAside}</header>{children}<button onClick={() => onChange(false)}>Close</button></div> : null
} }))

import AddASongModal from '@/components/AddASongModal'
import useUploadModal from '@/hooks/useUploadModal'
import { playlistTagDismissalKey, readDismissedPlaylistTags, writeDismissedPlaylistTags } from '@/libs/playlistTagDismissals'

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals()
  fixture.translate = false;
  fixture.translationGate = null;
  fixture.audioGate = null;
  fixture.pathname = '/playlists/test'
  fixture.translations = 0;
  fixture.audioPreparations = 0;
  fixture.translationSignal = undefined
})

test('places Create after the content on screens shorter than 900px', async () => {
  const originalHeight = window.innerHeight
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 899 })
  useUploadModal.setState({ isOpen: true })
  render(<AddASongModal />)
  const footer = document.querySelector('button[type=submit]')!.parentElement!
  expect(footer.className).toContain('relative')
  expect(footer.className).not.toContain('sticky')
  expect(footer.previousElementSibling?.textContent).toContain('This is paid song')
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
  act(() => window.dispatchEvent(new Event('resize')))
  expect(footer.className).toContain('sticky')
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight })
})

test('choosing a playlist alone closes without a discard warning', async () => {
  fixture.pathname = '/'
  useUploadModal.setState({ isOpen: true })
  render(<AddASongModal />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Test' }))
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(useUploadModal.getState().isOpen).toBe(false)
  expect(screen.queryByText('Close and discard changes?')).toBeNull()
})

test('entered song details still prompt before closing', async () => {
  useUploadModal.setState({ isOpen: true })
  render(<AddASongModal />)
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Song title'), 'Unfinished song')
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.getByText('Close and discard changes?')).toBeTruthy()
  expect(useUploadModal.getState().isOpen).toBe(true)
})

test('dropping a song checks its inferred title, author, and duration before Create', async () => {
  const song = { id: 7, title: 'ЧЕТВЁРТЫЙ ВСАДНИК', author: 'FACE', playlistTitles: ['Russian rap', 'Night mix'], tags: ['hip-hop', 'русский рэп'] }
  const save = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Try saving again.' }), { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ tags: ['hip-hop', 'focus'] })))
  const lookup = vi.fn<typeof fetch>(async (url, options) => options?.method === 'PATCH' ? save(url, options) : new Response(JSON.stringify({ song })))
  vi.stubGlobal('fetch', lookup)
  class FakeTransfer { files: File[] = []; items = { add: (file: File) => this.files.push(file) } }
  vi.stubGlobal('DataTransfer', FakeTransfer)
  useUploadModal.setState({ isOpen: true })
  render(<AddASongModal />)

  const audio = new File(['audio'], 'FACE - ЧЕТВЁРТЫЙ ВСАДНИК.mp3', { type: 'audio/mpeg' })
  const input = screen.getByLabelText<HTMLInputElement>('Select a song file')
  Object.defineProperty(input, 'files', { configurable: true, writable: true, value: null })
  Object.defineProperty(input, 'value', { configurable: true, get: () => input.files?.[0]?.name ?? '' })
  fireEvent.drop(document, { dataTransfer: { files: [audio], types: ['Files'], items: [] } })
  const warning = await screen.findByText(/Possible duplicate/)
  expect(warning.closest('header')).toBe(screen.getByRole('heading', { name: 'Add a song' }).parentElement)
  expect((screen.getByLabelText('Song title') as HTMLInputElement).value).toBe('ЧЕТВЁРТЫЙ ВСАДНИК')
  expect((screen.getByLabelText('Song author') as HTMLInputElement).value).toBe('FACE')
  const [url, options] = lookup.mock.calls[0]
  expect(url).toBe('/api/songs/duplicate')
  expect(JSON.parse(String(options?.body))).toEqual({ title: 'ЧЕТВЁРТЫЙ ВСАДНИК', author: 'FACE', size: audio.size, duration: 193 })

  const title = screen.getByLabelText('Song title')
  const author = screen.getByLabelText('Song author')
  await userEvent.type(title, ' (copy)')
  expect(screen.queryByText(/Checking for matching songs/)).toBeNull()
  expect(screen.queryByText(/Possible duplicate/)).toBeNull()
  await userEvent.type(author, ' Remix')
  expect(screen.queryByText(/Checking for matching songs/)).toBeNull()

  fireEvent.change(title, { target: { value: 'ЧЕТВЁРТЫЙ ВСАДНИК' } })
  expect(screen.queryByText(/Possible duplicate/)).toBeNull()
  fireEvent.change(author, { target: { value: 'FACE' } })
  expect(screen.getByText(/Possible duplicate/)).toBeTruthy()
  expect(lookup).toHaveBeenCalledOnce()

  await userEvent.click(screen.getByRole('button', { name: /^Create.*Ctrl\+Enter/ }))
  const duplicate = within(await screen.findByRole('dialog', { name: '“ЧЕТВЁРТЫЙ ВСАДНИК” already exists' }))
  expect(duplicate.getByText('FACE')).toBeTruthy()
  expect(duplicate.getByText('Russian rap, Night mix')).toBeTruthy()
  expect(duplicate.getByText('hip-hop, русский рэп')).toBeTruthy()
  expect(lookup).toHaveBeenCalledOnce()

  const user = userEvent.setup()
  const uploadTitle = duplicate.getByLabelText('New song title')
  const uploadForm = uploadTitle.closest('form')!
  const editTags = duplicate.getByRole('button', { name: 'Edit tags' })
  await user.click(editTags)
  expect(uploadTitle.isConnected).toBe(true)
  expect(uploadForm.hasAttribute('inert')).toBe(true)
  expect(duplicate.getByText('hip-hop, русский рэп')).toBeTruthy()
  expect(document.activeElement).toBe(duplicate.getByLabelText('Tags (image that comes with music)'))
  await user.click(duplicate.getByRole('button', { name: 'Remove tag русский рэп' }))
  const tagInput = duplicate.getByLabelText<HTMLInputElement>('Tags (image that comes with music)')
  await user.type(tagInput, 'focus')
  await user.click(duplicate.getByRole('button', { name: 'Save tags' }))
  expect((await duplicate.findByRole('alert')).textContent).toContain('Try saving again.')
  expect(tagInput.value).toBe('focus')
  await user.click(duplicate.getByRole('button', { name: 'Save tags' }))
  expect(await duplicate.findByText('hip-hop, focus')).toBeTruthy()
  expect(uploadForm.hasAttribute('inert')).toBe(false)
  expect(document.activeElement).toBe(editTags)

  for (const [url, options] of save.mock.calls) {
    expect(url).toBe('/api/songs/7')
    expect(JSON.parse(String(options?.body))).toEqual({ tags: ['hip-hop', 'focus'] })
  }

  await user.click(duplicate.getByRole('button', { name: 'Don’t upload' }))
  await user.click(screen.getByRole('button', { name: /^Create.*Ctrl\+Enter/ }))
  const reopened = within(await screen.findByRole('dialog', { name: '“ЧЕТВЁРТЫЙ ВСАДНИК” already exists' }))
  expect(reopened.getByText('hip-hop, focus')).toBeTruthy()
  expect(lookup.mock.calls.filter(([url]) => url === '/api/songs/duplicate')).toHaveLength(1)
})

const testPreparationOrder = test.each(['translations finish first', 'audio finishes first', 'audio fails'])

testPreparationOrder('conversion and translation run together (%s)', async outcome => {
  fixture.localized = false
  fixture.replace = false
  fixture.translate = true
  fixture.uploads.length = 0
  fixture.queries.length = 0
  let finishTranslation = () => {}
  fixture.translationGate = new Promise<void>(resolve => { finishTranslation = resolve })
  let finishConversion = () => {}
  let failConversion = () => {}
  fixture.audioGate = new Promise<void>((resolve, reject) => {
    finishConversion = resolve
    failConversion = () => reject(new Error('Audio conversion failed.'))
  })
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = () => {}
  Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: async () => new ArrayBuffer(1) })
  class FakeAudio { duration = 2; onloadedmetadata: (() => void) | null = null; set src(_: string) { queueMicrotask(() => this.onloadedmetadata?.()) } }
  class FakeTransfer { files: File[] = []; items = { add: (file: File) => this.files.push(file) } }
  let finishUpload = () => {}
  let succeed = false
  class FakeXHR {
    upload: Record<string, unknown> = {}; status = 400; responseText = JSON.stringify({ error: 'The database rejected the song tags. Apply the latest song-tag database update.' }); responseURL = '/api/songs'; onload: (() => void) | null = null
    open() {}
    setRequestHeader(name: string, value: string) { expect([name, value]).toEqual(['Authorization', 'Bearer test-token']) }
    getResponseHeader() { return 'application/json' }
    send(data: FormData) {
      fixture.uploads.push(data)

      if (succeed) {
        this.status = 200
        this.responseText = JSON.stringify({ id: 7 })
      }

      finishUpload = () => this.onload?.()
    }
  }
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('DataTransfer', FakeTransfer)
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
  useUploadModal.setState({ isOpen: true })
  render(<AddASongModal />)
  const user = userEvent.setup()
  await screen.findByRole('button', { name: 'Remove tag older' })
  await user.click(screen.getByRole('button', { name: 'Remove tag older' }))
  await user.click(screen.getByRole('button', { name: 'Remove tag common' }))
  const entered = Array.from({ length: 50 }, (_, index) => `tag${index}`)
  fireEvent.paste(screen.getByLabelText('Tags (image that comes with music)'), { clipboardData: { getData: () => entered.join('\n') } })
  await user.type(screen.getByLabelText('Song title'), 'Test song')
  await user.type(screen.getByLabelText('Song author'), 'Artist')
  await user.upload(screen.getByLabelText('Select a song file'), new File(['audio'], 'test.mp3', { type: 'audio/mpeg' }))
  await user.upload(screen.getByLabelText('Select an image'), new File(['image'], 'test.jpg', { type: 'image/jpeg' }))
  await waitFor(() => expect(document.querySelector('button[type=submit]')!.hasAttribute('disabled')).toBe(false))
  await user.click(document.querySelector('button[type=submit]')!)
  expect(await screen.findByText('Translating tags…')).toBeTruthy()
  expect(await screen.findByText('Converting 166.0 MB -> 41.0 MB… 5%')).toBeTruthy()
  expect(fixture.uploads).toHaveLength(0)

  if (outcome === 'audio fails') {
    act(() => failConversion())
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Audio conversion failed.'))
    expect(fixture.translationSignal?.aborted).toBe(true)
    await act(async () => finishTranslation())
    expect(screen.queryByText('14 translated tags added.')).toBeNull()
    expect(screen.getAllByRole('button', { name: /^Remove tag / })).toHaveLength(50)
    expect(fixture.uploads).toHaveLength(0)
    return
  }

  if (outcome === 'translations finish first') {
    act(() => finishTranslation())
    expect(await screen.findByText('14 translated tags added.')).toBeTruthy()
    expect(screen.getByText('Converting 166.0 MB -> 41.0 MB… 5%')).toBeTruthy()
    expect(fixture.uploads).toHaveLength(0)
    act(() => finishConversion())
  } else {
    act(() => finishConversion())
    expect(await screen.findByText('Waiting for tag translations…')).toBeTruthy()
    expect(fixture.uploads).toHaveLength(0)
    act(() => finishTranslation())
  }

  await waitFor(() => expect(fixture.uploads).toHaveLength(1))
  expect(screen.getByRole('button', { name: /Uploading/ }).getAttribute('aria-busy')).toBe('true')
  expect(screen.getByText('14 translated tags added.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Remove tag метка0' })).toBeTruthy()
  expect(screen.getAllByRole('button', { name: /^Remove tag / })).toHaveLength(64)
  act(() => finishUpload())
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('database rejected the song tags'))
  expect(JSON.parse(String(fixture.uploads[0].get('tags')))).toEqual([...entered, ...Array.from({ length: 14 }, (_, index) => `метка${index}`)])
  expect(screen.getAllByRole('button', { name: /^Remove tag / })).toHaveLength(50)
  expect(screen.queryByRole('button', { name: 'Remove tag метка0' })).toBeNull()
  succeed = true
  await user.click(document.querySelector('button[type=submit]')!)
  await waitFor(() => expect(fixture.uploads).toHaveLength(2))
  expect(fixture.translations).toBe(1)
  expect(fixture.audioPreparations).toBe(1)
  expect(screen.getByText('14 translated tags added.')).toBeTruthy()
  act(() => finishUpload())
  await screen.findByText('Song created.')
  expect(screen.queryByText('14 translated tags added.')).toBeNull()
  expect(fixture.queries.filter(table => table === '19_playlists')).toHaveLength(1)
})

test('playlist autofill skips Russian translations and fills no more than two English tags', async () => {
  fixture.localized = true
  fixture.uploads.length = 0
  useUploadModal.setState({ isOpen: true })
  render(<AddASongModal />)
  await screen.findByRole('button', { name: 'Remove tag focus' })
  expect(screen.getByRole('button', { name: 'Remove tag work' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Remove tag концентрация' })).toBeNull()
  expect(screen.getAllByRole('button', { name: /^Remove tag / })).toHaveLength(2)
  expect(within(screen.getByRole('group', { name: /Suggested tags/ })).queryByText('+ концентрация')).toBeNull()
})

test('undo restores the upload tags and their saved playlist preferences', async () => {
  fixture.localized = false
  fixture.replace = false
  fixture.uploads.length = 0
  const key = playlistTagDismissalKey('test-user', 'p1')
  writeDismissedPlaylistTags(localStorage, key, ['new1'])
  useUploadModal.setState({ isOpen: true })
  render(<AddASongModal />)
  const user = userEvent.setup()

  await user.click(await screen.findByRole('button', { name: 'Remove tag older' }))
  expect(readDismissedPlaylistTags(localStorage, key)).toEqual(['new1', 'older'])
  await user.keyboard('{Control>}z{/Control}')
  expect(screen.getByRole('button', { name: 'Remove tag older' })).toBeTruthy()
  expect(readDismissedPlaylistTags(localStorage, key)).toEqual(['new1'])

  await user.click(screen.getByRole('button', { name: '+ new0' }))
  expect(screen.getByRole('button', { name: 'Remove tag new0' })).toBeTruthy()
  await user.keyboard('{Control>}z{/Control}')
  expect(screen.queryByRole('button', { name: 'Remove tag new0' })).toBeNull()
  expect(screen.getByRole('button', { name: '+ new0' })).toBeTruthy()
  expect(readDismissedPlaylistTags(localStorage, key)).toEqual(['new1'])

  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(useUploadModal.getState().isOpen).toBe(false)
})

const testUploadModes = test.each([false, true])

testUploadModes('removed playlist tags stay suppressed through upload (replace=%s) and reopening', async replace => {
  fixture.uploads.length = 0
  fixture.queries.length = 0
  fixture.replace = replace
  fixture.localized = false
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = () => {}
  Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: async () => new ArrayBuffer(1) })
  class FakeAudio { duration = 2; onloadedmetadata: (() => void) | null = null; set src(_: string) { queueMicrotask(() => this.onloadedmetadata?.()) } }
  class FakeTransfer { files: File[] = []; items = { add: (file: File) => this.files.push(file) } }
  class FakeXHR {
    upload: Record<string, unknown> = {}; status = 0; responseText = ''; onload: (() => void) | null = null
    open() {}
    setRequestHeader(name: string, value: string) { expect([name, value]).toEqual(['Authorization', 'Bearer test-token']) }
    send(data: FormData) {
      fixture.uploads.push(data)

      if (replace && fixture.uploads.length === 1) {
        this.status = 409
        this.responseText = JSON.stringify({
          code: 'song_exists', song: { id: 7, title: 'Test song', author: 'ARTIST', playlistTitles: ['Earlier mix'], tags: ['ambient'] },
        })
      } else {
        this.status = 200;
        this.responseText = JSON.stringify({ id: 7 })
      }

      queueMicrotask(() => this.onload?.())
    }
  }
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('DataTransfer', FakeTransfer)
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
  useUploadModal.setState({ isOpen: true })
  const view = render(<AddASongModal />)
  const user = userEvent.setup()
  await screen.findByRole('button', { name: 'Remove tag older' })
  expect(screen.getByRole('button', { name: 'Remove tag common' })).toBeTruthy()
  expect(within(screen.getByRole('group', { name: /Suggested tags/ })).getByText('+ new0')).toBeTruthy()
  expect(fixture.queries).toContain('19_playlist_songs')
  expect(fixture.queries).toContain('19_songs')
  await user.click(screen.getByRole('button', { name: 'Remove tag older' }))
  await user.type(screen.getByLabelText('Tags (image that comes with music)'), 'rare{enter}')
  await user.click(screen.getByRole('button', { name: 'Remove tag rare' }))
  await user.type(screen.getByLabelText('Song title'), 'Test song')
  await user.type(screen.getByLabelText('Song author'), 'Artist')
  const song = new File(['audio'], 'test.mp3', { type: 'audio/mpeg' })
  await user.upload(screen.getByLabelText('Select a song file'), song)
  await user.upload(screen.getByLabelText('Select an image'), new File(['image'], 'test.jpg', { type: 'image/jpeg' }))
  await waitFor(() => expect(document.querySelector('button[type=submit]')!.hasAttribute('disabled')).toBe(false))
  await user.click(document.querySelector('button[type=submit]')!)
  await waitFor(() => { if (!fixture.uploads.length) throw new Error('No upload: ' + (screen.queryByRole('alert')?.textContent ?? 'no alert')) })

  if (replace) {
    const duplicate = within(await screen.findByRole('dialog', { name: '“Test song” already exists' }))
    expect(duplicate.getByText('ARTIST')).toBeTruthy()
    expect(duplicate.getByText('Earlier mix')).toBeTruthy()
    expect(duplicate.getByText('ambient')).toBeTruthy()
    await user.click(duplicate.getByRole('button', { name: 'Replace existing song' }))
    await screen.findByText('Song replaced.')
    expect(fixture.uploads[1].get('replaceSongId')).toBe('7')
  } else await screen.findByText('Song created.')

  expect(JSON.parse(String(fixture.uploads.at(-1)!.get('tags')))).not.toContain('older')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove tag common' })).toBeTruthy())
  expect(screen.queryByRole('button', { name: 'Remove tag older' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Remove tag rare' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  useUploadModal.getState().onOpen()
  await screen.findByRole('button', { name: 'Remove tag common' })
  expect(screen.queryByRole('button', { name: 'Remove tag older' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Remove tag rare' })).toBeNull()
  expect(within(screen.getByRole('group', { name: /Suggested tags/ })).queryByText('+ rare')).toBeNull()
  view.unmount()
  render(<AddASongModal />)
  await screen.findByRole('button', { name: 'Remove tag common' })
  expect(screen.queryByRole('button', { name: 'Remove tag rare' })).toBeNull()
})
