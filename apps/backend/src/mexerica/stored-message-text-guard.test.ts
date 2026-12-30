import { readdirSync, readFileSync } from 'node:fs'

import { expect, test } from 'bun:test'

const SRC = new URL('../', import.meta.url)

const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter(
    (path) => path.endsWith('.ts') && !path.endsWith('.test.ts') && !path.startsWith('lib/test/'),
  )
  .map((path) => ({ path, code: readFileSync(new URL(path, SRC), 'utf8') }))

const users = (pattern: RegExp) =>
  sources
    .filter(({ code }) => pattern.test(code))
    .map(({ path }) => path)
    .toSorted((a, b) => a.localeCompare(b))

test('only the stored-text module turns a stored message and its ranges into model text', () => {
  expect(users(/\brenderAttributedMessage\b/u)).toEqual([
    'lib/agent/message-metadata.ts',
    'mexerica/stored-message-text.ts',
  ])
  expect(users(/\b(?:outsideSpansBody|settledOutsideSpans)\b/u)).toEqual([
    'lib/agent/message-metadata.ts',
    'mexerica/outside-content.ts',
    'mexerica/stored-message-text.ts',
  ])
  expect(users(/\.outsideSpans\b|\boutsideSpans\s*[:?]/u)).toEqual([
    'lib/agent/message-metadata.ts',
    'mexerica/outside-content.ts',
    'mexerica/stored-message-text.ts',
    'mexerica/trigger-event-values.ts',
  ])
})

test('every path that hands a stored message to the model or a tool goes through it', () => {
  expect(
    users(/from '@\/mexerica\/stored-message-text'|from '\.\.?\/(?:\.\.\/)?stored-message-text'/u),
  ).toEqual([
    'lib/agent/db/transcript-read.ts',
    'lib/agent/pending-message-render.ts',
    'lib/agent/steering-history.ts',
    'lib/claude-code-preview/preview-history-preamble.ts',
    'mexerica/berga/history-intent.ts',
    'mexerica/chat-summary/service.ts',
    'mexerica/search/conversation-excerpt-text.ts',
    'mexerica/wiki-source.ts',
    'routes/agent/chat-preview-prepare.ts',
    'routes/mcp/control.ts',
  ])
})
