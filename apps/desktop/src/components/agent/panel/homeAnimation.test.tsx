// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

let reduceMotion = false

mock.module('framer-motion', () => ({
  motion: { div: 'div', span: 'span' },
  useReducedMotion: () => reduceMotion,
}))
const { AgentHomeAnimation } = await import('./homeAnimation')

const moves = (shown?: boolean) =>
  renderToStaticMarkup(createElement(AgentHomeAnimation, { title: 'Hello', shown })).includes(
    'animateTransform',
  )

test('the star turns only on the page on screen, and never with reduced motion', () => {
  assert.equal(moves(), true)
  assert.equal(moves(true), true)
  assert.equal(moves(false), false)
  reduceMotion = true
  assert.equal(moves(true), false)
})
