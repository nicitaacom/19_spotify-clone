// @vitest-environment node
import { expect, test } from 'vitest'

import { indexMp3Frames } from '@/app/(site)/slow-and-reverb/lib/mp3Frames'

// MPEG1 layer III at 44.1 kHz: 128 kbps is a 417 byte frame, 64 kbps a 208 byte one
const frame = (rateByte: number, bytes: number, text = '') => {
  const data = new Uint8Array(bytes)
  data.set([0xff, 0xfb, rateByte, 0x00])
  data.set(new TextEncoder().encode(text), 36)
  return data
}

test('lists where each frame starts, skipping the ID3 tag and the length header', async () => {
  const tag = new Uint8Array(30)
  tag.set([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 20])
  const file = new File(
    [tag, frame(0x90, 417, 'Xing'), frame(0x90, 417), frame(0x50, 208), frame(0x90, 417), new TextEncoder().encode('TAG')],
    'song.mp3',
    { type: 'audio/mpeg' },
  )

  const frames = await indexMp3Frames(file)

  expect(frames?.offsets).toEqual([447, 864, 1072])
  expect(frames?.frameSec).toBeCloseTo(1152 / 44100, 8)
  expect(frames?.duration).toBeCloseTo((3 * 1152) / 44100, 8)
})

test('leaves other formats to the audio element', async () => {
  expect(await indexMp3Frames(new File([frame(0x90, 417)], 'song.m4a', { type: 'audio/mp4' }))).toBeNull()
  expect(await indexMp3Frames(new File([new Uint8Array(5000)], 'noise.mp3', { type: 'audio/mpeg' }))).toBeNull()
})
