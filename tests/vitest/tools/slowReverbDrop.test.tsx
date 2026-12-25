import React from 'react'
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import SlowReverbEditor from '@/app/(site)/slow-and-reverb/components/SlowReverbEditor'

const engine = vi.hoisted(() => ({ loadFile: vi.fn(), fileName: 'first.mp3', buffer: {} }))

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

  act(() => { fireEvent.drop(hint, { dataTransfer }) })
  expect(engine.loadFile).toHaveBeenCalledExactlyOnceWith(second)
})
