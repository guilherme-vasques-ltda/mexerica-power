import assert from 'node:assert/strict'
import test from 'node:test'

import { isPlainToolPart, isLiftedCardPart } from '../../components/agent/panel/toolRuns.ts'
import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'
import { isAlwaysVisiblePart } from '../activity-detail/filter.ts'
import { toolDisplayName } from '../tool-labels.ts'

import { readResearchSources } from './sources.ts'

import type { ToolPart } from '../../components/agent/panel/parts.ts'

const answer = {
  service: 'Exa',
  sources: [
    { title: 'A page', url: 'https://www.example.com/a', domain: 'bank.test', date: '2026-12-01' },
    { title: ' ', url: 'http://example.org/b' },
    { title: 'Script', url: 'file:///etc/hosts' },
    { title: 'No link' },
  ],
}
const found = {
  service: 'Exa',
  sources: [
    {
      title: 'A page',
      url: 'https://www.example.com/a',
      domain: 'example.com',
      date: '2026-12-01',
    },
    { title: 'example.org', url: 'http://example.org/b', domain: 'example.org' },
  ],
}
const part = (output: unknown, toolName = 'mcp__nuphos-tools__research_search') =>
  ({
    type: 'tool',
    toolCallId: 'c1',
    toolName,
    state: 'output-available',
    input: {},
    output,
  }) as unknown as ToolPart
const text = JSON.stringify(answer)

test('the sources are read however the result arrives, with only web links', () => {
  for (const output of [
    answer,
    text,
    { content: [{ type: 'text', text }] },
    [{ type: 'text', text }],
    { structuredContent: answer },
  ])
    assert.deepEqual(readResearchSources(part(output)), found)
})

test('a page read with a long text still shows its source', () => {
  const long = JSON.stringify({ ...answer, text: 'a'.repeat(50_000) })

  assert.deepEqual(readResearchSources(part(long, 'research_read_page')), found)
})

test('sources stay in sight; a call without them is a plain step', () => {
  const card = part(answer)

  assert.equal(isPlainToolPart(card), false)
  assert.equal(isLiftedCardPart(card), true)
  assert.equal(isAlwaysVisiblePart(card), true)
  for (const plain of [
    part({ service: 'Exa', sources: [] }),
    part('research_off: nothing in use'),
    part(answer, 'web_search'),
    { ...card, state: 'output-error' } as ToolPart,
  ]) {
    assert.equal(readResearchSources(plain), null)
    assert.equal(isPlainToolPart(plain), true)
  }
})

test('the research tools are shown by translated labels, never their names', () => {
  const messages = loadAllLocalesForTest()
  const labels = { research_search: 'Search the web', research_read_page: 'Read a web page' }

  for (const [tool, label] of Object.entries(labels)) {
    assert.equal(toolDisplayName(`mcp__nuphos-tools__${tool}`), label)
    for (const [code, texts] of Object.entries(messages))
      assert.ok(texts[label], `${code}: ${label}`)
  }
})
