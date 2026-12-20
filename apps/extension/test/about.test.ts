import { expect, test } from 'bun:test'

import { extensionAbout } from '../src/shared/about'

test('reads the installed manifest and uses the verified store listing', () => {
  const about = extensionAbout('pt-BR', () => ({ version: '1.0.1' }))
  expect(about.version).toBe('1.0.1')
  expect(about.links.find(({ id }) => id === about.updateLink)?.href).toBe(
    'https://chromewebstore.google.com/detail/pnljfiofbejipilpehifomcblmafddlf',
  )
  expect(about.links.find(({ id }) => id === 'privacy')?.href).toBe(
    'https://mexerica.app/privacidade/',
  )
})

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
