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
    { metadata: {}, output: text },
  ])
    assert.deepEqual(readResearchSources(part(output)), found)
})

test('a date that is not a real day is left out, and the source stays', () => {
  const url = 'https://example.com/a'

  for (const date of [
    '2026-13-01',
    '2026-02-30',
    '0000-00-00',
    '2026-12-01T10:00',
    'soon',
    7,
    null,
  ])
    assert.deepEqual(readResearchSources(part({ service: 'Exa', sources: [{ url, date }] })), {
      service: 'Exa',
      sources: [{ title: 'example.com', url, domain: 'example.com' }],
    })
})

test("only Mexerica's own tools make a sources card, not another server's of the same name", () => {
  for (const ours of [
    'mcp__nuphos-tools__research_search',
    'nuphos-tools: research_search',
    'mcp.nuphos-tools.research_search',
    'nuphos-tools_research_read_page',
    'research_search',
  ])
    assert.deepEqual(readResearchSources(part(answer, ours)), found, ours)
  for (const theirs of [
    'mcp__other__research_search',
    'other: research_search',
    'mcp__nuphos-tools-x__research_search',
    'mcp__other__nuphos-tools__research_search',
  ])
    assert.equal(readResearchSources(part(answer, theirs)), null, theirs)
})

test('a page read with a long text still shows its source', () => {
  const long = JSON.stringify({ ...answer, text: 'a'.repeat(50_000) })

  assert.deepEqual(readResearchSources(part(long, 'research_read_page')), found)
})

test('the same link distinguishes a search result, a partial read and a page consulted', () => {
  const source = answer.sources[0]

  for (const reading of ['found', 'partial', 'consulted'] as const) {
    const output = { service: 'Exa', sources: [{ ...source, reading }] }
    const research =
      reading === 'found'
        ? part({ ...output, text: 'Search text does not prove a read.' })
        : part(
            { ...output, text: 'Page contents', truncated: reading === 'partial' },
            'mcp.nuphos-tools.research_read_page',
          )

    assert.deepEqual(readResearchSources(research)?.sources, [{ ...found.sources[0], reading }])
  }
})

test('an old, empty or contradictory result keeps the link without a reading label', () => {
  const source = answer.sources[0]
  const checked = { service: 'Exa', text: 'Page contents', truncated: false }

  for (const research of [
    part({ ...checked, sources: [source] }, 'research_read_page'),
    part({ ...checked, sources: [{ ...source, reading: 'verified' }] }, 'research_read_page'),
    part(
      { ...checked, sources: [{ ...source, reading: 'consulted' }], text: ' ' },
      'research_read_page',
    ),
    part(
      { ...checked, sources: [{ ...source, reading: 'consulted' }], truncated: true },
      'research_read_page',
    ),
    part({ ...checked, sources: [{ ...source, reading: 'found' }] }, 'research_read_page'),
    part({ ...checked, sources: [{ ...source, reading: 'consulted' }] }),
  ])
    assert.deepEqual(readResearchSources(research)?.sources, [found.sources[0]])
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

test('a monitored date belongs to the reply that read that source', () => {
  const url = 'https://example.com/returns'
  const first = {
    url,
    readAt: '2027-02-05T12:00:00.000Z',
    validUntil: '2027-02-06T12:00:00.000Z',
  }
  const second = {
    url,
    readAt: first.validUntil,
    validUntil: '2027-02-07T12:00:00.000Z',
  }
  const body = (source: typeof first) => ({ service: 'Mexerica', sources: [source] })
  const oldRead = part(body(first), 'research_read_page')
  const newRead = part(body(second), 'research_read_page')
  const ordinary = part({ service: 'Exa', sources: [second] }, 'research_read_page')
  const unrelated = part(body(second), 'get_task')

  assert.equal(readResearchSources(newRead)?.sources[0]?.readAt, second.readAt)
  assert.equal(readResearchSources(oldRead)?.sources[0]?.readAt, first.readAt)
  assert.equal(readResearchSources(ordinary)?.sources[0]?.readAt, undefined)
  assert.equal(readResearchSources(unrelated), null)
})
