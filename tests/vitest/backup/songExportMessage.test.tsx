import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { PlayableSongTransfer } from '@/app/features/backup/PlayableSongExport'
import useDbBackupModal from '@/app/features/backup/useDbBackupModal'

const exportSongs = vi.hoisted(() => vi.fn())

vi.mock('@/app/features/backup/exportPlayableSongs', () => ({ exportPlayableSongs: exportSongs }))
vi.mock('@/components/Modal', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))

afterEach(() => {
  cleanup()
  exportSongs.mockReset()
  useDbBackupModal.setState({ transferActive: false, songExportOpen: false })
})

const pressDownload = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Download songs' })) })

test('a closed Save as window is named, with the browser message', async () => {
  exportSongs.mockResolvedValue({ pickerError: 'AbortError: The user aborted a request.' })
  render(<PlayableSongTransfer />)
  await pressDownload()
  expect(screen.getByRole('status').textContent).toContain('the “Save as” window was closed')
  expect(screen.getByRole('status').textContent).toContain('AbortError: The user aborted a request.')
})

test('the Cancel export button is named as the reason', async () => {
  exportSongs.mockImplementation((_progress: unknown, signal: AbortSignal) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))

  render(<PlayableSongTransfer />)
  await pressDownload()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel export' })) })
  expect(screen.getByText('Export canceled: you pressed Cancel export.')).toBeTruthy()
})
