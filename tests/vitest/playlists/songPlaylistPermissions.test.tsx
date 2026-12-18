import { beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  userId: 'owner',
  rows: [] as { id: string; user_id: string }[],
}))

vi.mock('@/actions/playlists', () => ({
  getUserSongPlaylists: async () => ({ '1': [
    {
      id: 'a',
      slug: 'a',
      title: 'Mine'
    },
    {
      id: 'b',
      slug: 'b',
      title: 'Another owner'
    },
    {
      id: 'c',
      slug: 'c',
      title: 'Someone else'
    },
  ] }),
}))

vi.mock('@/libs/getOwnerIds', () => ({ isOwnerId: (id: string) => ['owner', 'owner2'].includes(id) }))

vi.mock('@/libs/supabaseServer', () => ({
  createServerComponentClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: mocks.userId } } }) },
    from: () => ({ select: () => ({ in: async () => ({ data: mocks.rows, error: null }) }) }),
  }),
}))

import { getSongPlaylists } from '@/actions/songPlaylists'

beforeEach(() => {
  mocks.userId = 'owner'
  mocks.rows = [{ id: 'a', user_id: 'owner' }, { id: 'b', user_id: 'owner2' }, { id: 'c', user_id: 'listener' }]
})

test('shows removal only where the playlist endpoint permits management', async () => {
  const playlists = await getSongPlaylists('1')
  expect(playlists.map(playlist => [playlist.id, playlist.canRemove])).toEqual([['a', true], ['b', true], ['c', false]])
  mocks.userId = 'listener'
  const listenerPlaylists = await getSongPlaylists('1')
  expect(listenerPlaylists.map(playlist => [playlist.id, playlist.canRemove])).toEqual([['a', false], ['b', false], ['c', true]])
})
