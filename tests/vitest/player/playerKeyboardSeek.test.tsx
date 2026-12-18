import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import PlayerContent from '@/components/PlayerContent'
import usePlayer from '@/hooks/usePlayer'
import usePlayerProgress from '@/hooks/usePlayerProgress'
import type { Song } from '@/types'

const sound = vi.hoisted(() => ({
  duration: () => 180,
  seek: vi.fn((position?: number) => position ?? 20),
  unload: vi.fn(),
}))

vi.mock('use-sound', () => ({ default: () => [() => {}, { pause() {}, sound }] }))
vi.mock('@/hooks/usePlayOnPhone', () => ({ default: () => ({ postNowPlaying() {}, volumeForHowl: (volume: number) => volume }) }))
vi.mock('@/hooks/usePreloadNextTrack', () => ({ default: () => {} }))
vi.mock('@/components/MediaItem', () => ({ default: () => null }))
vi.mock('@/components/LikeButton', () => ({ default: () => null }))
vi.mock('@/components/AddToPlaylistButton', () => ({ default: () => null }))
vi.mock('@/components/Slider', () => ({ default: () => null }))

const song = { id: '1', title: 'Test song', author: 'Artist', song_path: 'test.mp3' } as Song
const right = { key: 'ArrowRight', code: 'ArrowRight' }
const left = { key: 'ArrowLeft', code: 'ArrowLeft' }

afterEach(() => {
  cleanup()
  usePlayer.getState().reset()
  sound.seek.mockClear()
  vi.restoreAllMocks()
})

test('holding an arrow previews each step and seeks once on release', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
  render(<PlayerContent song={song} songUrl="test.mp3" onRefreshUrl={() => {}} />)

  fireEvent.keyDown(document.body, right)
  expect(usePlayerProgress.getState().seekPreview).toBe(25 / 180)

  // Match a keyboard with an initial 500 ms delay and 20 repeats per second.
  for (let time = 500; time < 3400; time += 50) {
    clock.mockReturnValue(time)
    fireEvent.keyDown(document.body, { ...right, repeat: true })
  }

  act(() => usePlayerProgress.getState().setProgress(23 / 180))
  const expectedPosition = 125
  expect(usePlayerProgress.getState().seekPreview).toBe(expectedPosition / 180)
  expect(sound.seek.mock.calls).toEqual([[]])

  fireEvent.keyUp(document.body, right)
  expect(sound.seek.mock.calls).toEqual([[], [expectedPosition]])
  expect(usePlayerProgress.getState().seekPreview).toBeNull()
  expect(usePlayerProgress.getState().progress).toBe(expectedPosition / 180)
  expect(usePlayer.getState().savedPosition).toBe(expectedPosition)
})

test('an arrow tap seeks five seconds and ignores a focused volume slider', () => {
  render(
    <>
      <button role="slider" aria-label="Volume" aria-valuenow={50}>Volume</button>
      <PlayerContent song={song} songUrl="test.mp3" onRefreshUrl={() => {}} />
    </>,
  )

  fireEvent.keyDown(document.body, left)
  fireEvent.keyUp(document.body, left)
  expect(sound.seek.mock.calls).toEqual([[], [15]])

  const slider = screen.getByRole('slider')
  slider.focus()
  fireEvent.keyDown(slider, right)
  fireEvent.keyUp(slider, right)
  expect(sound.seek.mock.calls).toEqual([[], [15]])
})

test('losing window focus cancels a held seek', () => {
  render(<PlayerContent song={song} songUrl="test.mp3" onRefreshUrl={() => {}} />)

  fireEvent.keyDown(document.body, right)
  fireEvent.blur(window)
  fireEvent.keyUp(document.body, right)
  expect(usePlayerProgress.getState().seekPreview).toBeNull()
  expect(sound.seek.mock.calls).toEqual([[]])
})
