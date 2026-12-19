import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { DecisionTitle } from './DecisionTitle'

test('DecisionTitle renders just the heading when source is absent or blank', () => {
  const plain = renderToStaticMarkup(createElement(DecisionTitle, null, 'Ship today?'))
  const blank = renderToStaticMarkup(createElement(DecisionTitle, { source: '   ' }, 'Ship today?'))

  assert.match(plain, /^<h3[^>]*>Ship today\?<\/h3>$/)
  assert.match(blank, /^<h3[^>]*>Ship today\?<\/h3>$/)
})

test('DecisionTitle renders a string source above the heading in sentence case', () => {
  const markup = renderToStaticMarkup(
    createElement(DecisionTitle, { source: 'Weekly report' }, 'Send the summary?'),
  )

  assert.match(markup, /Weekly report/)
  assert.match(markup, /text-\[12px\]/)
  assert.match(markup, /text-tertiary/)
  assert.ok(markup.indexOf('Weekly report') < markup.indexOf('Send the summary?'))
})

test('DecisionTitle renders a ReactNode source above the heading', () => {
  const markup = renderToStaticMarkup(
    createElement(
      DecisionTitle,
      { as: 'h1', source: createElement('span', { 'data-source': 'bot' }, 'Finance Bot') },
      'Approve invoice?',
    ),
  )

  assert.match(markup, /data-source="bot"/)
  assert.match(markup, /<h1[^>]*>Approve invoice\?<\/h1>/)
})
