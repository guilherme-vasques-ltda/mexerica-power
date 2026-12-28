import assert from 'node:assert/strict'
import { test } from 'node:test'

import { calculateEstimate, fallbackOf, parseBlock } from './index.mjs'

const board = {
  v: 1,
  type: 'task-board',
  props: {
    title: 'Saturday',
    columns: [
      { label: 'Next', tasks: [{ label: 'Review guide', owner: 'Nina' }] },
      { label: 'Done', tasks: [] },
    ],
  },
}
const layout = {
  v: 1,
  type: 'layout-plan',
  props: {
    title: 'Market',
    columns: 2,
    places: [{ label: 'Fruit', symbol: 'fruit' }, { label: 'Coffee' }],
  },
}
const quote = {
  v: 1,
  type: 'quantity-estimate',
  props: {
    title: 'Print',
    quantityLabel: 'Visitors',
    groupLabel: 'Visitors per copy',
    extraLabel: 'Reserve',
    resultLabel: 'Copies',
    quantity: 696,
    perUnit: 2,
    extraPercent: 10,
    unitPrice: 0.8,
    currency: 'BRL',
  },
}

test('drafts are optional and their text describes only the visible starting values', () => {
  for (const block of [board, layout, quote]) {
    assert.equal(parseBlock(block, { allowedIds: ['status-list@1'] }).ok, false)
    const parsed = parseBlock(
      { ...block, fallback: 'unrelated' },
      { allowedIds: [block.type + '@1'] },
    )
    assert.equal(parsed.ok, true)
    assert.doesNotMatch(fallbackOf(parsed.block), /unrelated/)
    assert.equal(parseBlock({ ...block, props: { ...block.props, onClick: 'run' } }).ok, false)
  }
  assert.match(fallbackOf(board), /Review guide · Nina/)
  assert.match(fallbackOf(layout), /1\. Fruit\n2\. Coffee/)
  assert.match(fallbackOf(quote), /383 × BRL 0.8 = BRL 306.4/)
})

test('the board has distinct stages, at least one task and at most twenty across all stages', () => {
  const valid = (columns) => parseBlock({ ...board, props: { ...board.props, columns } }).ok
  const [lane, empty] = board.props.columns
  assert.equal(valid([lane, lane]), false)
  assert.equal(valid([empty, { ...empty, label: 'New' }]), false)
  assert.equal(valid([lane, { ...empty, tasks: Array(20).fill({ label: 'Do' }) }]), false)
  assert.equal(valid([lane, { ...empty, tasks: [{ label: 'Bad\u200bname' }] }]), false)
})

test('a plan stays a bounded arrangement of known symbols and plain text', () => {
  const valid = (props) => parseBlock({ ...layout, props: { ...layout.props, ...props } }).ok
  assert.equal(valid({ columns: 3 }), false)
  assert.equal(valid({ places: [{ label: 'A' }, { label: 'B', symbol: 'html' }] }), false)
  assert.equal(valid({ places: Array(13).fill({ label: 'Table' }) }), false)
  assert.equal(valid({ places: [{ label: 'A\nB' }, { label: 'C' }] }), false)
})

test('the reserve is applied before rounding and costs use the precision of the currency', () => {
  const valid = (props) => parseBlock({ ...quote, props: { ...quote.props, ...props } }).ok
  assert.deepEqual(calculateEstimate(quote.props), { units: 383, total: 306.4 })
  assert.deepEqual(calculateEstimate({ ...quote.props, quantity: 9, unitPrice: 0.07 }), {
    units: 5,
    total: 0.35,
  })
  for (const bad of [
    { quantity: 1.5 },
    { perUnit: 0 },
    { extraPercent: 101 },
    { unitPrice: -1 },
    { unitPrice: 1.005 },
    { currency: 'bad!' },
    { currency: 'JPY' },
  ])
    assert.equal(valid(bad), false)
})
