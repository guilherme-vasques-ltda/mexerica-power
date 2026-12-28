import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CATALOG_IDS, filterCatalogIds } from '@mexerica/chat-ui'

import { DESKTOP_UI_CATALOG } from '../../../shared/mexerica/chat-ui-catalog.ts'

test('the Desktop announces only catalog ids, each once', () => {
  assert.deepEqual(filterCatalogIds([...DESKTOP_UI_CATALOG]), [...DESKTOP_UI_CATALOG])
  assert.ok(DESKTOP_UI_CATALOG.every((id) => CATALOG_IDS.includes(id)))
})
