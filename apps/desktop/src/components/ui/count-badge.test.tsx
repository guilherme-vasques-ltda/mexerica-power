import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { CountBadge } from './count-badge'

const view = (tone: 'unread' | 'attention') =>
  renderToStaticMarkup(createElement(CountBadge, { count: 3, tone }))

test('unread replies stay neutral while needs-you counts use the attention pigment', () => {
  const unread = view('unread')
  const attention = view('attention')

  assert.match(unread, /\bbg-action-primary\b/)
  assert.doesNotMatch(unread, /\bbg-status-attention\b/)
  assert.match(attention, /\bbg-status-attention\b/)
  assert.doesNotMatch(attention, /\bbg-action-primary\b/)
  assert.match(unread, />3<\/span>/)
  assert.match(attention, />3<\/span>/)
})

test('an unspecified tone still calls attention and a large count keeps its accessible label', () => {
  const html = renderToStaticMarkup(
    createElement(CountBadge, { count: 120, label: '120 questions need your answer' }),
  )

  assert.match(html, /\bbg-status-attention\b/)
  assert.match(html, /aria-label="120 questions need your answer"/)
  assert.match(html, />99\+<\/span>/)
})

test('an explicit max shortens the badge while keeping the md size and full label', () => {
  const html = renderToStaticMarkup(
    createElement(CountBadge, {
      count: 10,
      max: 9,
      size: 'md',
      tone: 'unread',
      label: '10 waiting for you',
    }),
  )

  assert.match(html, /\bh-5\b/)
  assert.match(html, /\bmin-w-5\b/)
  assert.match(html, /text-\[11px\]/)
  assert.match(html, /\bbg-action-primary\b/)
  assert.match(html, /aria-label="10 waiting for you"/)
  assert.match(html, />9\+<\/span>/)
})
