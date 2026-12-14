import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Song } from '@/types'

vi.mock('use-sound', () => ({ default: () => [() => {}, { pause() {}, sound: null }] }))
vi.mock('@/hooks/usePlayOnPhone', () => ({ default: () => ({ postNowPlaying() {}, volumeForHowl: (volume: number) => volume }) }))
vi.mock('@/hooks/usePreloadNextTrack', () => ({ default: () => {} }))
vi.mock('@/components/MediaItem', () => ({ default: ({ data }: { data: Song }) => <span>{data.title}</span> }))
vi.mock('@/components/LikeButton', () => ({ default: () => null }))
vi.mock('@/components/AddToPlaylistButton', () => ({ default: () => null }))
vi.mock('@/components/Slider', () => ({ default: () => null }))

import PlayerContent from '@/components/PlayerContent'
import usePlayer from '@/hooks/usePlayer'

afterEach(() => {
  cleanup()
  usePlayer.getState().reset()
  usePlayer.getState().setRepeatMode('next')
  localStorage.clear()
})

test('mobile repeat toggles the same player mode used by desktop playback', async () => {
  const song = { id: '1', title: 'Test song', author: 'Artist', user_id: 'owner', song_path: '', image_path: '' } as Song
  render(<PlayerContent song={song} songUrl="test.mp3" onRefreshUrl={() => {}} />)
  const [button, desktopButton] = screen.getAllByRole('button', { name: 'Repeat current song' })
  expect(button.getAttribute('aria-pressed')).toBe('false')
  await userEvent.click(button)
  expect(usePlayer.getState().repeatMode).toBe('one')
  expect(button.getAttribute('aria-pressed')).toBe('true')
  expect(desktopButton.getAttribute('aria-pressed')).toBe('true')
  await userEvent.click(desktopButton)
  expect(usePlayer.getState().repeatMode).toBe('next')
  expect(button.getAttribute('aria-pressed')).toBe('false')
})

test('a new player restores repeat without restoring playback', async () => {
  usePlayer.getState().setRepeatMode('one')
  usePlayer.getState().reset()
  expect(usePlayer.getState().repeatMode).toBe('one')

  vi.resetModules()
  const { default: reopenedPlayer } = await import('@/hooks/usePlayer')
  expect(reopenedPlayer.getState()).toMatchObject({ repeatMode: 'one', isPlaying: false, activeId: undefined })

  localStorage.setItem('player-repeat-mode', 'invalid')
  vi.resetModules()
  const { default: playerWithInvalidPreference } = await import('@/hooks/usePlayer')
  expect(playerWithInvalidPreference.getState().repeatMode).toBe('next')
})
