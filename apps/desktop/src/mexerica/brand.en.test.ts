import assert from 'node:assert/strict'
import test from 'node:test'

// The locale is read once at load, so pick English before the first import.
Object.assign(globalThis, {
  window: { addEventListener() {} },
  localStorage: { getItem: () => 'en' },
})
const { t } = await import('../i18n/index.ts')

test('English text shows the brand name', () => {
  assert.equal(t('Send to Nuphos'), 'Send to Mexerica')
  assert.equal(t('Hide Nuphos'), 'Hide Mexerica')
})

test('English text keeps what a person typed', () => {
  assert.equal(t('Failed to remove {name}', { name: 'Nuphos' }), 'Failed to remove Nuphos')
})
