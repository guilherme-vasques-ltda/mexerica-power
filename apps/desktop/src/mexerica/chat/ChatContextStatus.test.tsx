import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { ChatContextStatus, ComposerContext } from './ChatContextStatus'

test('chat context labels the used share and offers exact remaining tokens', () => {
  const html = renderToStaticMarkup(
    <ChatContextStatus usage={{ usedTokens: 250, limitTokens: 500 }} />,
  )

  assert.match(html, /50% of context used/)
  assert.match(html, /Conversation space: 250 of 500 left after the last reply/)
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
  assert.match(renderComposer('selected'), /25% of context used/)
  assert.equal(renderComposer('different'), '')
})
