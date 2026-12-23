import { afterEach, expect, test } from 'bun:test'

import { mexericaSearchConfig } from './mexerica-search'

const saved = process.env.MEXERICA_SEARCH_IN_FILES

afterEach(() => {
  if (saved === undefined) delete process.env.MEXERICA_SEARCH_IN_FILES
  else process.env.MEXERICA_SEARCH_IN_FILES = saved
})

test('searching inside files is on by default and only false turns it off', () => {
  delete process.env.MEXERICA_SEARCH_IN_FILES
  expect(mexericaSearchConfig().inFiles).toBe(true)
  process.env.MEXERICA_SEARCH_IN_FILES = 'false'
  expect(mexericaSearchConfig().inFiles).toBe(false)
})
