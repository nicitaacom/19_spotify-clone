import React, { useState } from 'react'
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SongTagsInput } from '@/components/SongTagsInput'
import { songTagsWithDraft } from '@/libs/songTags'

afterEach(cleanup)

function Editor({ initial = [], maxTags }: { initial?: string[]; maxTags?: number }) {
  const [tags, setTags] = useState(initial)
  return <><SongTagsInput value={tags} onChange={setTags} showGeneralSuggestions={false} maxTags={maxTags} /><output>{JSON.stringify(tags)}</output></>
}

test('pastes blank-line-separated tags in order', () => {
  render(<Editor />)
  fireEvent.paste(screen.getByLabelText('Tags (image that comes with music)'), { clipboardData: { getData: () => '0-8 black screen\n\n8-14 somebody on a roof\n\n14-17 boy girl hands together\n\n17-24 cs go pit glock poor aim\n\n24-26 hate chat messages\n\n26-28 black screen transition' } })
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual(['0-8 black screen', '8-14 somebody on a roof', '14-17 boy girl hands together', '17-24 cs go pit glock poor aim', '24-26 hate chat messages', '26-28 black screen transition'])
})

test('inserts typed and pasted tags after the selected tag', async () => {
  const user = userEvent.setup()
  render(<Editor initial={['first', 'last']} />)
  await user.click(screen.getByRole('button', { name: 'Insert tag after first' }))
  const input = screen.getByLabelText('Tags (image that comes with music)') as HTMLInputElement
  await user.type(input, 'middle{enter}')
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual(['first', 'middle', 'last'])
  fireEvent.paste(input, { clipboardData: { getData: () => 'one\r\ntwo' } })
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual(['first', 'middle', 'one', 'two', 'last'])
  expect(songTagsWithDraft(['first', 'last'], 'middle', 1)).toEqual(['first', 'middle', 'last'])
})

test('Ctrl+Z undoes removal, a pasted batch, and a typed tag in order', async () => {
  const user = userEvent.setup()
  render(<Editor initial={['first', 'last']} />)
  const input = screen.getByLabelText<HTMLInputElement>('Tags (image that comes with music)')
  const tags = () => JSON.parse(screen.getByRole('status').textContent!)
  await user.click(screen.getByRole('button', { name: 'Insert tag after first' }))
  await user.type(input, 'middle{enter}')
  await user.paste('one\ntwo')
  await user.keyboard('{Backspace}')
  expect(tags()).toEqual(['first', 'middle', 'one', 'last'])

  await user.keyboard('{Control>}z{/Control}')
  expect(tags()).toEqual(['first', 'middle', 'one', 'two', 'last'])
  await user.keyboard('{Control>}z{/Control}')
  expect(tags()).toEqual(['first', 'middle', 'last'])
  await user.keyboard('{Control>}z{/Control}')
  expect(tags()).toEqual(['first', 'last'])
  expect(input.dataset.insertIndex).toBe('1')
  expect(input.value).toBe('')
})

test('Ctrl+Z leaves browser text undo available while typing a tag draft', async () => {
  const user = userEvent.setup()
  render(<Editor initial={['first']} />)
  const input = screen.getByLabelText<HTMLInputElement>('Tags (image that comes with music)')
  await user.type(input, 'second{enter}unfinished')
  expect(fireEvent.keyDown(input, { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(true)
  expect(screen.getByRole('button', { name: 'Remove tag second' })).toBeTruthy()
})

test('clicking between tags focuses the input and pastes a single tag there', async () => {
  const user = userEvent.setup()
  render(<Editor initial={['184-188 first', '188-192 last']} />)
  const insert = screen.getByRole('button', { name: 'Insert tag after 184-188 first' })
  expect(insert.compareDocumentPosition(screen.getByText('188-192 last')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await user.click(insert)
  const input = screen.getByLabelText('Tags (image that comes with music)') as HTMLInputElement
  expect(document.activeElement).toBe(input)
  expect(input.dataset.insertIndex).toBe('1')
  await user.paste('186-188 middle')
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual(['184-188 first', '186-188 middle', '188-192 last'])
  expect(input.value).toBe('')
})

test('keyboard users can focus the insertion control and add a tag', async () => {
  const user = userEvent.setup()
  render(<Editor initial={['first', 'last']} />)
  await user.tab()
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Insert tag after first' }))
  await user.keyboard('{Enter}')
  expect(document.activeElement).toBe(screen.getByLabelText('Tags (image that comes with music)'))
  await user.paste('middle')
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual(['first', 'middle', 'last'])
})

test('keeps invalid pasted text available for correction', () => {
  render(<Editor initial={['first']} />)
  const input = screen.getByLabelText('Tags (image that comes with music)') as HTMLInputElement
  fireEvent.paste(input, { clipboardData: { getData: () => 'good\nbad<script>' } })
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual(['first'])
  expect(input.value).toBe('good,bad<script>')
  expect(screen.getByRole('alert').textContent).toContain('Tag "bad<script>" contains "<" at character 4')
})

test('hides an unfinished draft in an upload preview and restores it afterwards', async () => {
  const user = userEvent.setup()
  const view = render(<SongTagsInput value={['first']} onChange={() => {}} showGeneralSuggestions={false} />)
  const input = screen.getByLabelText('Tags (image that comes with music)') as HTMLInputElement
  await user.type(input, 'draft')
  view.rerender(<SongTagsInput value={['first', 'draft', 'перевод']} onChange={() => {}} showGeneralSuggestions={false} disabled hideDraft />)
  expect(input.value).toBe('')
  view.rerender(<SongTagsInput value={['first']} onChange={() => {}} showGeneralSuggestions={false} />)
  expect(input.value).toBe('draft')
})

test('allows 64 pasted tags and rejects a 65th tag', () => {
  render(<Editor />)
  const input = screen.getByLabelText('Tags (image that comes with music)') as HTMLInputElement
  const tags = Array.from({ length: 64 }, (_, index) => `tag${index}`)
  fireEvent.paste(input, { clipboardData: { getData: () => [...tags, 'tag64'].join('\n') } })
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual([])
  expect(screen.getByRole('alert').textContent).toContain('64')
  fireEvent.change(input, { target: { value: '' } })
  fireEvent.paste(input, { clipboardData: { getData: () => tags.join('\n') } })
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual(tags)
  expect(input.disabled).toBe(true)
})

test('Ctrl+Z works when adding a tag disables the input at the limit', async () => {
  const user = userEvent.setup()
  render(<Editor initial={['first']} maxTags={2} />)
  const input = screen.getByLabelText<HTMLInputElement>('Tags (image that comes with music)')
  await user.type(input, 'last{enter}')
  expect(input.disabled).toBe(true)
  await user.keyboard('{Control>}z{/Control}')
  expect(input.disabled).toBe(false)
  expect(document.activeElement).toBe(input)
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual(['first'])
})

test('editing allows a saved list containing entered tags and translations', async () => {
  const tags = Array.from({ length: 64 }, (_, index) => `tag${index}`)
  const user = userEvent.setup()
  render(<Editor initial={tags} maxTags={64} />)
  expect(screen.getByText(/64\/64 tags including translations/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Remove tag tag0' }))
  const input = screen.getByLabelText('Tags (image that comes with music)') as HTMLInputElement
  await user.click(input)
  await user.paste('replacement')
  expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual([...tags.slice(1), 'replacement'])
})
