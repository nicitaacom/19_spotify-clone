import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'

import CoverImage from '@/components/CoverImage'

afterEach(cleanup)

const sizesFor = (sizes: string) => {
  render(<CoverImage fill sizes={sizes} src="https://example.test/cover.jpg" alt="cover" />)
  return screen.getByAltText('cover').getAttribute('sizes')
}

test('a small square box asks for a copy tall enough to fill it from a 16:9 cover', () => {
  expect(sizesFor('48px')).toBe('86px')
})

test('the screen width inside a media condition stays as written', () => {
  expect(sizesFor('(max-width: 767px) 36px, 48px')).toBe('(max-width: 767px) 64px, 86px')
})

test('a width given in vw stays as written', () => {
  expect(sizesFor('(min-width: 640px) 25vw, 50vw')).toBe('(min-width: 640px) 25vw, 50vw')
})
