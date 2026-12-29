import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { ListTop } from './AreaTitle'

const berga = <div data-berga-row="">BERGA</div>
const top = (page: 0 | 1 | 2, teamView = true) =>
  renderToStaticMarkup(<ListTop teamView={teamView} page={page} berga={berga} />)

test('each page of the list opens with its area name', () => {
  assert.match(top(0), /<h2[^>]*data-area-title=""[^>]*>Conversations<\/h2>/)
  assert.match(top(1), /<h2[^>]*data-area-title=""[^>]*>Jobs<\/h2>/)
  assert.match(top(2), /<h2[^>]*data-area-title=""[^>]*>Inbox<\/h2>/)
})

test("BERGA's row stays with the Conversations and leaves Tasks and the Inbox", () => {
  const bots = top(0)

  assert.ok(bots.includes('data-berga-row'))
  assert.ok(
    bots.indexOf('data-berga-row') < bots.indexOf('data-area-title'),
    'Berga above the Conversations list',
  )
  assert.ok(!top(1).includes('data-berga-row'))
  assert.ok(!top(2).includes('data-berga-row'))
})

test('an open scope gets neither the title nor BERGA', () => {
  assert.equal(top(0, false), '')
})
