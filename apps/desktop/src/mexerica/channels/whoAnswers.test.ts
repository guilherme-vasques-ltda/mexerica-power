import assert from 'node:assert/strict'
import { test } from 'node:test'

import { whoAnswers } from './whoAnswers.ts'

const agent = (sessionId: string, title: string, paused = false) => ({
  sessionId,
  title,
  ownerId: 'o',
  groupPause: { paused, canPause: true },
})
const ana = agent('ana', 'Ana')
const maria = agent('maria', 'Ana Maria')
const beto = agent('beto', 'Beto', true)
const says = (chips: string[], text = '', repliedTo?: string) => {
  const { kind, agents } = whoAnswers([ana, maria, beto], { chips, text, repliedTo })

  return [kind, ...agents.map((each) => each.sessionId)]
}

test('without a call, every Agent that is not paused can answer', () => {
  assert.deepEqual(says([]), ['can', 'ana', 'maria'])
  assert.deepEqual(says(['person-id'], '@Marina olha isto'), ['can', 'ana', 'maria'])
  assert.deepEqual(whoAnswers([], { chips: [], text: '' }).kind, 'people')
  assert.deepEqual(whoAnswers([beto], { chips: [], text: '' }).kind, 'paused')
})

test('a call, a typed name or a reply leaves only who was called', () => {
  assert.deepEqual(says(['agent:wake:ana']), ['only', 'ana'])
  assert.deepEqual(says([], 'oi @ana maria, pode ver?'), ['only', 'maria'])
  assert.deepEqual(says([], '', 'ana'), ['only', 'ana'])
  assert.deepEqual(says(['agent:reference:maria'], '', 'ana'), ['only', 'ana'])
  assert.deepEqual(says([], 'mande para x@ana.com'), ['can', 'ana', 'maria'])
})

test('a paused Agent does not answer, and one only talked about is not called', () => {
  assert.deepEqual(says(['agent:wake:beto']), ['paused', 'beto'])
  assert.deepEqual(says(['agent:wake:beto', 'agent:wake:ana']), ['only', 'ana'])
  assert.deepEqual(says(['agent:reference:ana']), ['nobody'])
})
