import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const { MessageResponse } = await import('../../components/agent/MessageResponse')

test('MessageResponse renders all 5 callout types, custom titles, and preserves ordinary blockquotes', () => {
  const md = [
    '> [!NOTE]\n> Note body.',
    '',
    '> [!TIP] Shortcut\n> Press `Cmd+K`.',
    '',
    '> [!IMPORTANT]\n> Important body.',
    '',
    '> [!WARNING]\n> Warning body.',
    '',
    '> [!CAUTION]\n> Caution body.',
    '',
    '> [!FOO]\n> Unknown marker.',
    '',
    '> Ordinary quote.',
  ].join('\n')

  const html = renderToStaticMarkup(
    createElement(MessageResponse, { streaming: false, children: md }),
  )

  assert.match(html, /data-callout="note"/)
  assert.match(html, /data-callout="tip"/)
  assert.match(html, /Shortcut/)
  assert.match(html, /data-callout="important"/)
  assert.match(html, /data-callout="warning"/)
  assert.match(html, /data-callout="caution"/)
  assert.match(html, /Unknown marker/)
  assert.match(html, /Ordinary quote/)
  assert.equal(html.match(/<blockquote /g)?.length, 2)
  assert.equal(html.match(/<aside /g)?.length, 5)
})
