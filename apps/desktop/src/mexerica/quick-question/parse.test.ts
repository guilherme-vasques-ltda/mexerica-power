import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QuickQuestionContractError, parseAnswer, parseContinuation, parseOffer } from './parse.ts'

const offer = {
  version: 1,
  ai: 'ready',
  connections: [{ runtimeId: 'mine', label: 'My AI', models: ['small'] }],
  research: { service: 'Exa', ready: true, callsPerQuestion: 3, callsPerDay: 50 },
}
const source = {
  id: 1,
  title: 'A page',
  url: 'https://example.com/a',
  domain: 'example.com',
  reading: 'consulted',
}
const answer = { version: 1, id: 'q', text: 'Yes [1].', research: 'done', sources: [source] }

test('only a null offer means a server without quick questions', () => {
  assert.equal(parseOffer(null), null)
  assert.deepEqual(parseOffer(offer)?.connections, offer.connections)
  for (const wrong of [
    undefined,
    {},
    '',
    { ...offer, version: 2 },
    { ...offer, ai: 'maybe' },
    { ...offer, connections: undefined },
    { ...offer, research: { ...offer.research, callsPerDay: '50' } },
  ])
    assert.throws(() => parseOffer(wrong), QuickQuestionContractError)
})

test('an answer outside the contract is a failure, never an empty answer', () => {
  assert.equal(parseAnswer(answer, 'q').sources[0]?.reading, 'consulted')
  for (const wrong of [
    null,
    {},
    { ...answer, id: 'another' },
    { ...answer, text: '  ' },
    { ...answer, research: 'maybe' },
    { ...answer, sources: undefined },
    { ...answer, sources: [source, source] },
    { ...answer, sources: [{ ...source, id: 0 }] },
    { ...answer, sources: [{ ...source, reading: 'read' }] },
    { ...answer, sources: [{ ...source, url: 'data:text/html,hello' }] },
    { ...answer, sources: [{ ...source, url: 'file:///etc/passwd' }] },
    { ...answer, sources: [{ ...source, url: 'not an address' }] },
  ])
    assert.throws(() => parseAnswer(wrong, 'q'), QuickQuestionContractError)
  const dropped = parseAnswer({ ...answer, sources: [{ ...source, next: 'not-a-token' }] }, 'q')

  assert.equal(dropped.sources[0]?.next, undefined)
})

test('a continued page is plain text, and a leftover part is never the whole page', () => {
  const token = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:2'
  const kept = parseAnswer(
    { ...answer, sources: [{ ...source, reading: 'partial', next: token }] },
    'q',
  )

  assert.equal(kept.sources[0]?.next, token)
  assert.equal(
    parseContinuation({ version: 1, text: 'The rest.', reading: 'consulted' }).reading,
    'consulted',
  )
  assert.equal(
    parseContinuation({ version: 1, text: 'More.', reading: 'consulted', next: token }).reading,
    'partial',
  )
  for (const wrong of [
    null,
    { version: 2, text: 'x', reading: 'partial' },
    { version: 1, text: 1, reading: 'partial' },
    { version: 1, text: 'x', reading: 'maybe' },
  ])
    assert.throws(() => parseContinuation(wrong), QuickQuestionContractError)
  assert.equal(
    parseContinuation({ version: 1, text: 'x', reading: 'consulted', next: 'nope' }).next,
    undefined,
  )
})
