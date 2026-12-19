import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseCatalogCapabilities } from './contract.ts'
import { catalogPageSearch, parseCatalogCounts } from './pages-contract.ts'

test('paging is used only when the server announces it with catalog connections', () => {
  const on = { composioCatalog: true, composioConnections: true, composioCatalogPages: 1 }

  assert.equal(parseCatalogCapabilities(on).pages, true)
  assert.equal(parseCatalogCapabilities({ ...on, composioConnections: false }).pages, undefined)
  assert.equal(parseCatalogCapabilities({ ...on, composioCatalogPages: true }).pages, undefined)
  assert.equal(parseCatalogCapabilities({ composioCatalog: true }).pages, undefined)
})

test('the counts keep only well-formed categories and whole numbers', () => {
  assert.deepEqual(
    parseCatalogCounts({
      total: 7,
      categories: { social: 5, more: 2, 'Bad Id': 3, media: -1, ai: 1.5, maps: '2' },
    }),
    { total: 7, categories: { social: 5, more: 2, media: 0, ai: 0, maps: 0 } },
  )
  assert.deepEqual(parseCatalogCounts(null), { total: 0, categories: {} })
  assert.deepEqual(parseCatalogCounts({ total: 'x', categories: [] }), {
    total: 0,
    categories: {},
  })
})

test('the page query sends only what is set, with an empty only list kept as such', () => {
  assert.equal(catalogPageSearch({ order: [], hide: [] }), '')
  assert.equal(
    catalogPageSearch({
      q: '  insta ',
      category: 'social',
      order: ['messaging', 'social'],
      hide: ['slack', 'notion'],
      only: [],
      cursor: '40',
    }),
    '?q=insta&category=social&order=messaging%2Csocial&hide=slack%2Cnotion&only=&cursor=40',
  )
})

test('the category preview is used only when the server announces it along with paging', () => {
  const on = {
    composioCatalog: true,
    composioConnections: true,
    composioCatalogPages: 1,
    composioCatalogPreview: 1,
  }

  assert.equal(parseCatalogCapabilities(on).preview, true)
  assert.equal(
    parseCatalogCapabilities({ ...on, composioCatalogPages: undefined }).preview,
    undefined,
  )
  assert.equal(parseCatalogCapabilities({ ...on, composioCatalogPreview: true }).preview, undefined)
  assert.equal(
    parseCatalogCapabilities({ ...on, composioCatalogPreview: undefined }).preview,
    undefined,
  )
})

test('the preview query asks for the first few of every category', () => {
  assert.equal(
    catalogPageSearch({ order: ['messaging'], hide: [], per: 8 }),
    '?order=messaging&per=8',
  )
})
