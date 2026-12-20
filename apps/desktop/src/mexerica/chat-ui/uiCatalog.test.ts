import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CATALOG_IDS, filterCatalogIds } from '@mexerica/chat-ui'

import {
  DESKTOP_UI_CATALOG,
  NO_CHAT_UI_CAPABILITIES,
  parseChatUiCapabilities,
} from '../../../shared/mexerica/chat-ui-catalog.ts'

test('the Desktop announces only catalog ids, each once', () => {
  assert.deepEqual(filterCatalogIds([...DESKTOP_UI_CATALOG]), [...DESKTOP_UI_CATALOG])
  assert.ok(DESKTOP_UI_CATALOG.every((id) => CATALOG_IDS.includes(id)))
})

test('a server that announces the field and its blocks is read as such', () => {
  assert.deepEqual(
    parseChatUiCapabilities({ uiCatalog: 1, renderUi: 1, catalog: ['callout@1', 7] }),
    {
      uiCatalog: true,
      renderUi: true,
      catalog: ['callout@1'],
    },
  )
})

test('an older server, or an unknown answer, announces no block', () => {
  for (const raw of [undefined, null, [], 'x', {}, { uiCatalog: true }, { uiCatalog: 2 }]) {
    assert.deepEqual(parseChatUiCapabilities(raw), NO_CHAT_UI_CAPABILITIES)
  }
  assert.deepEqual(parseChatUiCapabilities({ uiCatalog: 1 }), {
    uiCatalog: true,
    renderUi: false,
    catalog: [],
  })
})
