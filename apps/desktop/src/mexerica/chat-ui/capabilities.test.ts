import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  SUPPORTED_UI_CATALOG,
  serverChatUiSupport,
} from '../../../shared/mexerica/chat-ui-capabilities.ts'
import { mexericaToolLabel, mexericaToolNoun, shownToolLabel } from '../tool-labels.ts'

describe('Desktop chat UI capabilities and tool labels (MEP-1090, MEP-1091)', () => {
  test('SUPPORTED_UI_CATALOG starts empty until Desktop renderers land', () => {
    assert.deepEqual(SUPPORTED_UI_CATALOG, [])
  })

  test('serverChatUiSupport handles legacy servers and filters new server catalogs', () => {
    assert.deepEqual(serverChatUiSupport(undefined), { supported: false, catalog: [] })
    assert.deepEqual(serverChatUiSupport({ roleAvatars: true }), { supported: false, catalog: [] })
    assert.deepEqual(
      serverChatUiSupport({
        chatUiRender: true,
        chatUiCatalog: ['info-card@1', 'future@9', 'callout@1'],
      }),
      { supported: true, catalog: ['callout@1', 'info-card@1'] },
    )
  })

  test('render_ui never displays its raw tool name or mcp__ prefix', () => {
    for (const rawName of ['render_ui', 'mcp__nuphos-tools__render_ui']) {
      const label = mexericaToolLabel(rawName)
      const shown = shownToolLabel(rawName, rawName)
      const noun = mexericaToolNoun(rawName)

      assert.equal(label, 'Showing a visual block')
      assert.equal(shown, 'Showing a visual block')
      assert.equal(noun, 'Visual block')
      assert.ok(!label.includes('render_ui'))
      assert.ok(!label.includes('mcp__'))
    }
  })
})
