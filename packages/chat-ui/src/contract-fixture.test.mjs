import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { parseBlock } from './index.mjs'

const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/info-card-contract.json', import.meta.url), 'utf8'),
)

test('the shared info-card cases match the catalog', () => {
  for (const { name, block, infoCard } of fixture.cases) {
    const parsed = parseBlock(block)

    assert.equal(parsed.ok && parsed.block.type === 'info-card', infoCard, name)
  }
})
