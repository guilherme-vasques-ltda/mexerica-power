import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { CATALOG_IDS, fallbackOf, parseBlock, toMarkdown } from '@mexerica/chat-ui'

const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

describe('@mexerica/chat-ui desktop contract', () => {
  test('parses a valid info-card block and generates deterministic markdown fallback', () => {
    assert.deepEqual(CATALOG_IDS, [
      'callout@1',
      'info-card@1',
      'data-table@1',
      'sources@1',
      'link-preview@1',
      'map@1',
      'message-draft@1',
      'status-list@1',
      'task-board@1',
      'layout-plan@1',
      'quantity-estimate@1',
    ])

    const res = parseBlock({
      v: 1,
      type: 'info-card',
      props: {
        title: 'Pedidos da semana',
        stats: [
          {
            label: 'Total',
            value: 120,
            delta: { value: '10%', direction: 'up', good: 'up' },
          },
        ],
      },
    })

    assert.equal(res.ok, true)
    if (res.ok) {
      assert.equal(fallbackOf(res.block), toMarkdown(res.block))
      assert.match(fallbackOf(res.block), /\*\*Pedidos da semana\*\*/)
    }
  })

  test('rejects invalid version, extra properties, and script links', () => {
    assert.equal(
      parseBlock({ v: 2, type: 'callout', props: { tone: 'note', body: 'Oi' } }).ok,
      false,
    )
    assert.equal(
      parseBlock({ v: 1, type: 'callout', props: { tone: 'note', body: 'Oi' }, extra: 1 }).ok,
      false,
    )
    assert.equal(
      parseBlock({
        v: 1,
        type: 'sources',
        props: { items: [{ id: 1, title: 'X', url: SCRIPT_URL }] },
      }).ok,
      false,
    )
  })
})
