import { expect, test } from 'bun:test'

// Run with: cd apps/desktop && bun test src/mexerica/vaultRemoval.test.ts

await import('../i18n')
const { removalMessage } = await import('./vaultRemoval')

test('the message says which session ended, and never that the whole account signed out', () => {
  expect(removalMessage({ thisDevice: true, sessionEnded: false }, 'Mac')).toBe(
    'This device left the Vault. You are still signed in to this account.',
  )
  expect(removalMessage({ thisDevice: false, sessionEnded: true }, 'Phone')).toContain(
    'Phone left the Vault and its session was ended',
  )
  expect(removalMessage({ thisDevice: false, sessionEnded: false }, 'Phone')).toContain(
    'its session was not ended',
  )
  expect(removalMessage({ thisDevice: false }, 'Phone')).toBeNull()
})
