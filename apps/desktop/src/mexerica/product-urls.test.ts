import assert from 'node:assert/strict'
import { test } from 'node:test'

import { changelogFeedUrl, changelogIndexUrl, isChangelogPage } from './product-urls.ts'

test('What is new follows the app language where the site has a page', () => {
  assert.equal(changelogIndexUrl('pt-BR'), 'https://www.mexerica.app/pt/changelog')
  assert.equal(changelogIndexUrl('pt-PT'), 'https://www.mexerica.app/pt/changelog')
  assert.equal(changelogIndexUrl('es-AR'), 'https://www.mexerica.app/es/changelog')
  assert.equal(changelogIndexUrl('es'), 'https://www.mexerica.app/es/changelog')
  assert.equal(changelogIndexUrl('de'), 'https://www.mexerica.app/changelog')
  assert.equal(changelogIndexUrl('en'), 'https://www.mexerica.app/changelog')
  assert.equal(changelogFeedUrl('pt-BR'), 'https://www.mexerica.app/pt/changelog/feed.json')
})

test('only the site changelog pages count as changelog pages', () => {
  for (const url of [
    'https://www.mexerica.app/changelog/#v0-176-0',
    'https://www.mexerica.app/pt/changelog/?embed=1#v0-176-0',
    'https://www.mexerica.app/es/changelog/',
  ])
    assert.ok(isChangelogPage(url), url)
  for (const url of [
    'https://www.mexerica.app/changelog',
    'https://www.mexerica.app/pt/download/',
    'https://www.mexerica.app/changelog.evil.example/',
    'https://evil.example/changelog/',
    'https://www.mexerica.app.evil.example/changelog/',
  ])
    assert.ok(!isChangelogPage(url), url)
})
