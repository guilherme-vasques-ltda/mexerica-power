import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { OttoApprovalPost } from './OttoApprovalPost'

test('the card shows the post as it goes out, never the raw input', () => {
  const html = renderToStaticMarkup(
    createElement(OttoApprovalPost, {
      input: {
        postId: 'p1',
        account: 'Ana',
        network: 'x',
        items: ['Primeira parte', 'Segunda parte'],
        at: '2026-12-21T18:00',
      },
    }),
  )

  assert.match(html, /X · Ana/u)
  assert.match(html, /Primeira parte/u)
  assert.match(html, /Segunda parte/u)
  assert.match(html, /Time in your Otto account/u)
  assert.doesNotMatch(html, /2026-12-21T18:00|"network"|postId/u)
})

test('publishing now says so, and a LinkedIn page is named', () => {
  const html = renderToStaticMarkup(
    createElement(OttoApprovalPost, {
      input: { account: 'Ana', network: 'linkedin', items: ['Oi'], linkedinPage: '42' },
    }),
  )

  assert.match(html, /LinkedIn · Ana/u)
  assert.match(html, /Publish now/u)
  assert.match(html, /LinkedIn page · 42/u)
})
