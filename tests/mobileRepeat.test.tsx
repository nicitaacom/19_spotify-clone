import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Song } from '@/types'

vi.mock('use-sound', () => ({ default: () => [() => {}, { pause() {}, sound: null }] }))
vi.mock('@/hooks/usePlayOnPhone', () => ({ default: () => ({ postNowPlaying() {}, volumeForHowl: (volume: number) => volume }) }))
vi.mock('@/hooks/usePreloadNextTrack', () => ({ default: () => {} }))
vi.mock('@/components/MediaItem', () => ({ default: ({ data }: { data: Song }) => <span>{data.title}</span> }))
vi.mock('@/components/LikeButton', () => ({ default: () => null }))
vi.mock('@/components/AddToPlaylistButton', () => ({ default: () => null }))
vi.mock('@/components/Slider', () => ({ default: ({ value, onChange }: { value: number; onChange: (value: number) => void }) => <input aria-label="Volume" type="range" min="0" max="1" step="0.01" value={value} onChange={event => onChange(Number(event.target.value))} /> }))

import PlayerContent from '@/components/PlayerContent'
import usePlayer from '@/hooks/usePlayer'

afterEach(() => {
  cleanup()
  usePlayer.getState().reset()
  const playerState = usePlayer.getState()
  if (playerState.repeatMode !== 'next') playerState.setRepeatMode('next')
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
  const playerState = usePlayer.getState()
  if (playerState.repeatMode !== 'one') playerState.setRepeatMode('one')
  usePlayer.getState().reset()
  expect(usePlayer.getState().repeatMode).toBe('one')

  vi.resetModules()
  const { default: reopenedPlayer } = await import('@/hooks/usePlayer')
  expect(reopenedPlayer.getState()).toMatchObject({ repeatMode: 'one', isPlaying: false, activeId: undefined })

  const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(key =>
    key === 'player-repeat-mode' ? 'invalid' : null,
  )
  vi.resetModules()
  const { default: playerWithInvalidPreference } = await import('@/hooks/usePlayer')
  expect(playerWithInvalidPreference.getState().repeatMode).toBe('next')
  getItem.mockRestore()
})

test('player volume restores and saves with the existing persist key', () => {
  const savedVolume = JSON.stringify({ state: { volume: 0.35 }, version: 0 })
  const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(key =>
    key === 'player-volume' ? savedVolume : null,
  )
  const setItem = vi.spyOn(Storage.prototype, 'setItem')
  const song = { id: 'volume-test', title: 'Test song', author: 'Artist', user_id: 'owner', song_path: '', image_path: '' } as Song

  try {
    render(<PlayerContent song={song} songUrl="test.mp3" onRefreshUrl={() => {}} />)
    const volume = screen.getByLabelText('Volume') as HTMLInputElement
    expect(volume.value).toBe('0.35')

    fireEvent.change(volume, { target: { value: '0.6' } })
    expect(setItem).toHaveBeenCalledWith('player-volume', JSON.stringify({ state: { volume: 0.6 }, version: 0 }))
  } finally {
    getItem.mockRestore()
    setItem.mockRestore()
  }
})
