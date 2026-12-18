import { afterEach, expect, test, vi } from 'vitest'
import { requestTagTranslations } from '@/libs/requestTagTranslations.mjs'

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs()
})

test('the model is told how many translation slots remain', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'test-placeholder')
  const request = vi.fn(async (_url: string, _options: RequestInit) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ pairs: [{ tag: 'tag0', translation: 'метка0' }] }) } }] }), { status: 200 }))
  vi.stubGlobal('fetch', request)
  const tags = Array.from({ length: 50 }, (_, index) => `tag${index}`)
  expect(await requestTagTranslations(tags, 14)).toEqual(['метка0'])
  const options = request.mock.calls[0][1] as RequestInit
  const body = JSON.parse(String(options.body))
  expect(JSON.parse(body.messages[1].content)).toEqual({ tags, max_translations: 14 })
  expect(body.messages[0].content).toContain('no more than max_translations')
})
