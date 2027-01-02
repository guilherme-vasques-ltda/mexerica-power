import assert from 'node:assert/strict'
import test from 'node:test'

import { parseTalk, talkRequest } from '../../../shared/mexerica/project-talk.ts'

import { followsEnd } from './at-end.ts'
import { citedIn, typedAt } from './mentions.ts'
import { noticesFor } from './notices.ts'

const PROJECT = '11111111-1111-1111-1111-111111111111'

test('a longer name is never read as a shorter one, and only an @ cites', () => {
  const agents = [
    { id: 'project', name: 'Bot of the project' },
    { id: 'li', name: 'Li' },
    { id: 'lia', name: 'Lia' },
  ]

  assert.deepEqual(citedIn(agents, '@Lia how much?'), ['lia'])
  assert.deepEqual(citedIn(agents, '@li, and @Bot of the project'), ['project', 'li'])
  assert.deepEqual(citedIn(agents, 'Lia said so, @Liana'), [])
})

test('what is typed after an @ is offered only at the caret', () => {
  assert.deepEqual(typedAt('hi @Li', 6), { query: 'Li', from: 3 })
  assert.equal(typedAt('me@example.com', 14), null)
  assert.equal(typedAt('@Lia done', 9), null)
})

test('only the latest run of an Agent leaves a notice', () => {
  const talk = parseTalk({
    // Newest first, as the server answers.
    runs: [
      { messageId: 'c', agentId: 'project', state: 'running' },
      { messageId: 'b', agentId: 'lia', state: 'unsupported_ai' },
      { messageId: 'a', agentId: 'project', state: 'no_computer' },
      { messageId: 'a', agentId: 'nina', state: 'no_computer' },
    ],
  })

  assert.deepEqual(
    [...noticesFor(talk)],
    [
      ['a', { computer: ['nina'] }],
      ['b', { ai: ['lia'] }],
    ],
  )
})

test('the routes are the project’s own, and an address is never built from a loose id', () => {
  assert.deepEqual(talkRequest('team', { kind: 'projectTalk', projectId: PROJECT }), {
    method: 'GET',
    path: `/teams/team/mexerica-projects/${PROJECT}/talk`,
  })
  assert.throws(() => talkRequest('team', { kind: 'projectTalk', projectId: '../x' }))
  assert.deepEqual(parseTalk(null).messages, [])
})

test('only scrolling up leaves the end of the conversation', () => {
  const box = (scrollTop: number) => ({ scrollHeight: 1000, scrollTop, clientHeight: 400 })

  assert.equal(followsEnd(true, 300, box(300)), true, 'the content grew under the reader')
  assert.equal(followsEnd(true, 300, box(100)), false, 'the reader went up')
  assert.equal(followsEnd(false, 100, box(200)), false, 'still reading above')
  assert.equal(followsEnd(false, 200, box(560)), true, 'back at the end')
})
