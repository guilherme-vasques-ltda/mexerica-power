import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QuickQuestionContractError, parseAnswer, parseOffer } from './parse.ts'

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
})
