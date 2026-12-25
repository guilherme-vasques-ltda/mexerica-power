import { afterEach, expect, test } from 'bun:test'

import { mexericaPagesConfig } from './mexerica-pages'

const KEYS = ['MEXERICA_PAGES', 'MEXERICA_PAGES_URL', 'MEXERICA_PAGES_KEY'] as const
const set = (...values: (string | undefined)[]) => {
  KEYS.forEach((key, i) => {
    process.env[key] = values[i] ?? ''
  })
}

afterEach(() => set())

test('publishing is offered only with the switch on, an HTTPS address and the key', () => {
  set()
  expect(mexericaPagesConfig()).toBeNull()
  set(undefined, 'https://pages.example/', undefined)
  expect(mexericaPagesConfig()).toBeNull()
  set(undefined, 'http://pages.example', 'k')
  expect(mexericaPagesConfig()).toBeNull()
  set('false', 'https://pages.example', 'k')
  expect(mexericaPagesConfig()).toBeNull()
  set(undefined, 'https://pages.example/', 'k')
  expect(mexericaPagesConfig()).toEqual({ url: 'https://pages.example', key: 'k' })
})
