import { afterEach, expect, test, vi } from 'vitest'

const translate = vi.hoisted(() => vi.fn())
vi.mock('@/libs/requestTagTranslations.mjs', () => ({ requestTagTranslations: translate }))
vi.mock('@/app/api/backup/requireUser', () => ({ requireUser: async () => ({ userId: 'owner' }) }))
vi.mock('@/libs/getOwnerIds', () => ({ isOwnerId: () => true }))

import { POST } from '@/app/api/songs/tag-translations/route'
import { fetchBilingualSongTags } from '@/libs/fetchBilingualSongTags'

afterEach(() => { vi.unstubAllGlobals(); translate.mockReset() })

test('50 tags allow only 14 translations even if the model returns more', async () => {
  const entered = Array.from({ length: 50 }, (_, index) => `tag${index}`)
  const translated = Array.from({ length: 50 }, (_, index) => `метка${index}`)
  translate.mockResolvedValue(translated)
  vi.stubGlobal('fetch', (url: string, options: RequestInit) => POST(new Request(`https://example.invalid${url}`, options)))
  expect(await fetchBilingualSongTags(entered)).toEqual([...entered, ...translated.slice(0, 14)])
  expect(translate).toHaveBeenCalledWith(entered, 14)
})

test('a full list remains unchanged without calling the model', async () => {
  const tags = Array.from({ length: 64 }, (_, index) => `tag${index}`)
  vi.stubGlobal('fetch', (url: string, options: RequestInit) => POST(new Request(`https://example.invalid${url}`, options)))
  expect(await fetchBilingualSongTags(tags)).toEqual(tags)
  expect(translate).not.toHaveBeenCalled()
})

test('63 tags leave one slot and an empty list skips translation', async () => {
  const tags = Array.from({ length: 63 }, (_, index) => `tag${index}`)
  translate.mockResolvedValue(['метка0', 'метка1'])
  vi.stubGlobal('fetch', (url: string, options: RequestInit) => POST(new Request(`https://example.invalid${url}`, options)))
  expect(await fetchBilingualSongTags(tags)).toEqual([...tags, 'метка0'])
  expect(translate).toHaveBeenCalledWith(tags, 1)
  translate.mockClear()
  expect(await fetchBilingualSongTags([])).toEqual([])
  expect(translate).not.toHaveBeenCalled()
})
