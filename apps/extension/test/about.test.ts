import { expect, test } from 'bun:test'

import { extensionAbout } from '../src/shared/about'

test('missing or malformed manifest version does not disable links', () => {
  const missing = extensionAbout('ur', () => {
    throw new Error('manifest unavailable')
  })
  const malformed = extensionAbout('ur', () => ({ version: {} }))
  expect(missing.version).toBeNull()
  expect(malformed).toEqual(missing)
  expect(missing.links.find(({ id }) => id === 'documentation')?.href).toBe(
    'https://docs.mexerica.app/ur/introduction',
  )
})
