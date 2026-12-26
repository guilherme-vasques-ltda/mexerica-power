import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { publishRuntimeStates } from '../../lib/agentRuntimeStates'
import { ChatContextStatus, ComposerContext, ContextUsageDetail } from './ChatContextStatus'

test('chat context labels the used share and offers exact remaining tokens', () => {
  const html = renderToStaticMarkup(
    <ChatContextStatus usage={{ usedTokens: 250, limitTokens: 500 }} />,
  )

  assert.match(html, /50% of the conversation space used/)
  assert.match(html, /250 left of 500\./)
  assert.match(html, /aria-label="50% of the conversation space used\. 250 left of 500\."/)
  assert.doesNotMatch(html, /token/i)
  assert.equal(renderToStaticMarkup(<ChatContextStatus />), '')
})

function renderComposer(currentValue: string) {
  return renderToStaticMarkup(
    <ComposerContext
      runtimeState={{
        schemaVersion: 2,
        state: 'idle',
        phase: 'idle',
        epoch: 'outer-a',
        providerEpoch: 'inner-a',
        contextUsage: { model: 'selected', usedTokens: 25, limitTokens: 100 },
      }}
      modelControl={{
        saving: false,
        data: {
          status: 'ready',
          options: [{ kind: 'model', id: 'm', name: 'Model', currentValue, options: [] }],
        },
      }}
    />,
  )
}

test('the composer projects only the window reported by its model', () => {
  assert.match(renderComposer('selected'), /25% of the conversation space used/)
  assert.match(renderComposer('different'), /Unavailable/)
  assert.doesNotMatch(renderComposer('different'), /25%/)
})

test('the meter is a button that opens the detail, not a hover-only hint', () => {
  const html = renderToStaticMarkup(
    <ChatContextStatus usage={{ usedTokens: 250, limitTokens: 500 }} />,
  )

  assert.match(html, /<button/)
  assert.match(html, /aria-haspopup|aria-expanded/)
})

const detail = (usage: Parameters<typeof ContextUsageDetail>[0]['usage']) =>
  renderToStaticMarkup(<ContextUsageDetail usage={usage} used="u" remaining="r" />)

test('the detail names each reported count in plain words, and skips the rest', () => {
  const full = detail({
    usedTokens: 50000,
    limitTokens: 200000,
    freshTokens: 1200,
    cacheReadTokens: 48000,
    cacheWriteTokens: 900,
    outputTokens: 640,
  })

  for (const label of [
    'Total used',
    'Read for the first time',
    'Reread from the conversation',
    'Saved for the next reply',
    'Written in the last reply',
  ])
    assert.match(full, new RegExp(label))
  assert.match(full, />50,000</)
  assert.doesNotMatch(full, /200,000/)
  assert.doesNotMatch(full, /cache|token/i)
  assert.doesNotMatch(full, /does not report/)

  const minimal = detail({ usedTokens: 25, limitTokens: 100 })

  assert.match(minimal, /Total used/)
  assert.doesNotMatch(
    minimal,
    /Read for the first time|Reread from the conversation|Saved for the next reply|Written in the last reply/,
  )
  assert.doesNotMatch(minimal, /does not report/)

  const partial = detail({ usedTokens: 25, limitTokens: 100, freshTokens: 5, outputTokens: 3 })

  assert.match(partial, /This provider does not report the other details\./)
})

test('a Bot uses its own published context when the channel has no send runtime', () => {
  publishRuntimeStates([
    [
      'bot-context',
      {
        schemaVersion: 2,
        state: 'idle',
        phase: 'idle',
        epoch: 'a',
        providerEpoch: 'b',
        contextUsage: { model: 'connected', usedTokens: 13, limitTokens: 100 },
      },
    ],
  ])
  const html = renderToStaticMarkup(
    <ComposerContext
      sessionId="bot-context"
      modelControl={{
        saving: false,
        data: {
          status: 'ready',
          options: [
            { id: 'model', kind: 'model', currentValue: 'connected', name: 'Model', options: [] },
          ],
        },
      }}
    />,
  )

  assert.match(html, /13% of the conversation space used/)
})
