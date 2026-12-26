import React from 'react'
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import SlowReverbEditor from '@/app/(site)/slow-and-reverb/components/SlowReverbEditor'

const engine = vi.hoisted(() => ({ loadFile: vi.fn(), fileName: 'first.mp3' as string | null, buffer: {} as object | null, isUnpacking: false }))

vi.mock('@/app/(site)/slow-and-reverb/hooks/useSlowReverbEngine', () => ({
  useSlowReverbEngine: () => ({ ...engine, duration: 10, speed: 1, reverb: 0, bass: 0, pitchSemitones: 0, pitchEnabled: false }),
}))

vi.mock('@/app/(site)/slow-and-reverb/components/AlbumArt', () => ({ default: () => null }))
vi.mock('@/app/(site)/slow-and-reverb/components/Waveform', () => ({ default: () => null }))
vi.mock('@/app/(site)/slow-and-reverb/components/EffectSliderRow', () => ({ default: () => null }))
vi.mock('@/app/(site)/slow-and-reverb/components/PitchToggleRow', () => ({ default: () => null }))
vi.mock('@/app/providers/PlaybackSyncProvider', () => ({ useExclusivePlaybackSource: () => {} }))
vi.mock('@/hooks/useSpacebarPlayback', () => ({ useSpacebarPlayback: () => {} }))

afterEach(() => {
  cleanup()
  engine.loadFile.mockClear()
  Object.assign(engine, { fileName: 'first.mp3', buffer: {}, isUnpacking: false })
})

const second = new File(['audio'], 'second.mp3', { type: 'audio/mpeg' })
const dataTransfer = { types: ['Files'], items: [{ kind: 'file' }], files: [second], dropEffect: 'none' }

test('a second song can be dropped while the first one is open', () => {
  const view = render(<SlowReverbEditor />)
  expect(screen.getByText('first.mp3')).toBeTruthy()

  act(() => { fireEvent(window, createEvent.dragEnter(window, { dataTransfer })) })
  const hint = screen.getByText('Drop your audio file anywhere')
  // outside the page tree, so the player bar stays under it
  expect(view.container.contains(hint)).toBe(false)

  // a real release: the mouse-move comes first and hides the hint, then the drop lands on the page
  act(() => { fireEvent.pointerMove(window) })
  expect(screen.queryByText('Drop your audio file anywhere')).toBeNull()

  act(() => { fireEvent.drop(screen.getByText('first.mp3'), { dataTransfer }) })
  expect(engine.loadFile).toHaveBeenCalledExactlyOnceWith(second)
})

test('a drop on the empty state box opens the song once', () => {
  Object.assign(engine, { fileName: null, buffer: null })
  render(<SlowReverbEditor />)

  act(() => { fireEvent.drop(screen.getByText('🎵 Drop an MP3 here or click to browse'), { dataTransfer }) })
  expect(engine.loadFile).toHaveBeenCalledExactlyOnceWith(second)
})

test('a song is shown before it is unpacked, with download waiting', () => {
  Object.assign(engine, { buffer: null, isUnpacking: true })
  render(<SlowReverbEditor />)

  expect(screen.getByText('first.mp3')).toBeTruthy()
  const download = screen.getByRole('button', { name: 'Preparing download…' }) as HTMLButtonElement
  expect(download.disabled).toBe(true)
})
