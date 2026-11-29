import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { useHotkey } from '@/hooks/useHotkey'

const CTRL: Array<'ctrl'> = ['ctrl']
function Shortcut({ onPress }: { onPress: () => void }) {
  useHotkey({ hotkey: 'k', modifiers: CTRL, onKeyPressFn: onPress })
  return <input aria-label="Search" />
}
afterEach(cleanup)

test('matches the physical K key with a non-English layout and prevents browser search', () => {
  const onPress = vi.fn()
  const { getByLabelText } = render(<Shortcut onPress={onPress} />)
  const event = new KeyboardEvent('keydown', { key: 'л', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true })
  getByLabelText('Search').dispatchEvent(event)
  expect(onPress).toHaveBeenCalledOnce()
  expect(event.defaultPrevented).toBe(true)
  fireEvent.keyDown(document, { key: 'k', code: 'KeyL', ctrlKey: true })
  expect(onPress).toHaveBeenCalledOnce()
})
