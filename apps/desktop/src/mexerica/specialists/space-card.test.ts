import assert from 'node:assert/strict'
import test from 'node:test'

import { isLiftedCardPart, isPlainToolPart } from '../../components/agent/panel/toolRuns.ts'
import { isAlwaysVisiblePart } from '../activity-detail/filter.ts'

import { readSpaceCard } from './space-card.ts'

import type { ToolPart } from '../../components/agent/panel/parts.ts'

const answer = { computer: 'Mac da Ana', deviceId: 'mac', items: [] }
const part = (over: Partial<ToolPart> = {}) =>
  ({
    type: 'tool',
    toolCallId: 'one',
    toolName: 'mcp__nuphos-tools__berga_disk_space',
    state: 'output-available',
    input: {},
    output: { content: [{ type: 'text', text: JSON.stringify(answer) }] },
    ...over,
  }) as ToolPart

test('a finished analysis is a card under the answer that names the Mac to open', () => {
  assert.deepEqual(readSpaceCard(part()), { deviceId: 'mac', label: 'Mac da Ana' })
  assert.ok(isLiftedCardPart(part()) && isAlwaysVisiblePart(part()) && !isPlainToolPart(part()))
})

test('OpenCode’s way of naming the tool and wrapping its result is read too', () => {
  const output = { metadata: { truncated: false }, output: JSON.stringify(answer) }

  for (const toolName of ['berga_disk_space', 'nuphos-tools_berga_disk_space'])
    assert.deepEqual(readSpaceCard(part({ toolName, output })), {
      deviceId: 'mac',
      label: 'Mac da Ana',
    })
})

test('an analysis still going, a failure and another server’s tool are not', () => {
  for (const other of [
    part({ output: { ...answer, goOnWith: 1 } }),
    part({ output: { computer: 'Mac da Ana' } }),
    part({ state: 'output-error' }),
    part({ toolName: 'mcp__other__berga_disk_space' }),
  ]) {
    assert.equal(readSpaceCard(other), null)
    assert.ok(isPlainToolPart(other))
  }
})
