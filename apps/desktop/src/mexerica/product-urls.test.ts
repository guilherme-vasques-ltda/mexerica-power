import assert from 'node:assert/strict'
import { test } from 'node:test'

import { changelogUrl } from './product-urls.ts'

test('What is new follows the app language where the site has a page', () => {
  assert.equal(changelogUrl('pt-BR'), 'https://docs.mexerica.app/pt-br/changelog')
  assert.equal(changelogUrl('pt-PT'), 'https://docs.mexerica.app/pt-pt/changelog')
  assert.equal(changelogUrl('es'), 'https://docs.mexerica.app/es-ar/changelog')
  assert.equal(changelogUrl('ur'), 'https://docs.mexerica.app/ur/changelog')
  assert.equal(changelogUrl('ja'), 'https://docs.mexerica.app/en/changelog')
  assert.equal(changelogUrl('en'), 'https://docs.mexerica.app/en/changelog')
})
