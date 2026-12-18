import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const { MessageResponse } = await import('../../components/agent/MessageResponse')

test('read-only checklist renders icons, progress count for 3+ items, SR labels, and no native checkbox', () => {
  const md = [
    '- [x] Review schema',
    '- [x] Run unit tests',
    '- [ ] Update changelog',
    '- [ ] Tag release',
    '- [x] Notify team',
  ].join('\n')

  const html = renderToStaticMarkup(
    createElement(MessageResponse, { streaming: false, children: md }),
  )

  assert.doesNotMatch(html, /<input[^>]+type="checkbox"/)
  assert.match(html, /3 of 5/)
  assert.match(html, /Done/)
  assert.match(html, /Pending/)
  assert.match(html, /line-through/)
  assert.doesNotMatch(html, /cursor-pointer/)
})

test('short checklist (fewer than 3 items) omits progress header and nested checklist renders cleanly', () => {
  const shortMd = ['- [x] First', '- [ ] Second'].join('\n')
  const shortHtml = renderToStaticMarkup(
    createElement(MessageResponse, { streaming: false, children: shortMd }),
  )

  assert.doesNotMatch(shortHtml, /1 of 2/)
  assert.doesNotMatch(shortHtml, /<input[^>]+type="checkbox"/)

  const nestedMd = [
    '- [x] Parent done',
    '  - [ ] Child pending',
    '  - [x] Child done',
    '- [ ] Sibling pending',
  ].join('\n')
  const nestedHtml = renderToStaticMarkup(
    createElement(MessageResponse, { streaming: false, children: nestedMd }),
  )

  assert.match(nestedHtml, /2 of 4/)
  assert.match(nestedHtml, /Child pending/)
  assert.match(nestedHtml, /Child done/)
  assert.doesNotMatch(nestedHtml, /<input[^>]+type="checkbox"/)
})

test('ordinary unordered list keeps standard list-disc rendering', () => {
  const html = renderToStaticMarkup(
    createElement(MessageResponse, { streaming: false, children: '- One\n- Two' }),
  )

  assert.match(html, /list-disc/)
  assert.doesNotMatch(html, /data-task-done/)
})
