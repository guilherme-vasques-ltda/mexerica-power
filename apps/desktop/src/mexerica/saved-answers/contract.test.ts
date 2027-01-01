import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  changeSavedAnswer,
  deleteSavedAnswer,
  keepableQuestion,
  keepAnswer,
  listSavedAnswers,
  savedAnswersOffered,
} from '../../../electron/mexerica/saved-answers.ts'
import { AtlasHttpError } from '../../../electron/agent/http.ts'

// The shapes apps/backend/src/mexerica/saved-answers/{view,question}.ts answer with.
const row = {
  id: 'a1',
  question: 'Which size?',
  body: 'For the blue shirt.',
  options: ['Ask'],
  multiSelect: false,
  answer: { choices: ['Ask'] },
  scope: 'agent',
  agentSessionId: 'nina',
  agentName: 'Nina',
  keptBy: { userId: 'u1', name: 'Ana' },
  editedBy: { userId: '' },
  version: 2,
  createdAt: '2026-12-28T12:00:00.000Z',
  updatedAt: '2026-12-28T12:00:00.000Z',
  canManage: true,
}

function server(answer: unknown) {
  const sent: unknown[][] = []
  const send = (async (...args: unknown[]) => {
    sent.push(args)
    if (answer instanceof Error) throw answer

    return answer
  }) as never

  return { sent, send }
}

test('only version one offers it; an older server or the switch off answers 404', async () => {
  for (const features of [null, {}, { savedAnswers: 2 }])
    assert.equal(await savedAnswersOffered('t', server(features).send), false)
  assert.equal(await savedAnswersOffered('t', server({ savedAnswers: 1 }).send), true)
  const gone = new AtlasHttpError('Not found', 404, 'not_found')

  assert.equal(await savedAnswersOffered('t', server(gone).send), false)
  await assert.rejects(savedAnswersOffered('t', server(new Error('offline')).send), /offline/)
})

test('each call goes to its route with only what the server takes', async () => {
  const one = server(row)

  assert.deepEqual(await keepAnswer('t/1', 'req', { scope: 'team' }, one.send), row)
  await changeSavedAnswer('t/1', 'a/1', { version: 2, answer: { text: 'x' } }, one.send)
  await deleteSavedAnswer('t/1', 'a/1', one.send)
  const base = '/teams/t%2F1/mexerica-saved-answers'

  assert.deepEqual(
    one.sent.map((args) => args.slice(0, 3)),
    [
      ['POST', base, { requestId: 'req', scope: 'team' }],
      ['PATCH', `${base}/a%2F1`, { version: 2, answer: { text: 'x' } }],
      ['DELETE', `${base}/a%2F1`, undefined],
    ],
  )
})

test('the list skips rows it cannot read and refuses an answer that is no list', async () => {
  const list = server({ items: [row, { id: 'broken' }], paused: true })

  assert.deepEqual(await listSavedAnswers('t', list.send), { items: [row], paused: true })
  await assert.rejects(listSavedAnswers('t', server({}).send), /Unreadable/)
})

test('a question keeps only the places that exist', async () => {
  const said = { question: 'Which size?', body: 'For the blue shirt.', answer: { text: 'M' } }
  const answered = server({
    canKeep: true,
    said,
    places: {
      agent: { exists: false, canWrite: false },
      project: { exists: true, canWrite: false, name: 'Ipê', projectId: 'p' },
      team: { exists: true, canWrite: true },
    },
  })

  assert.deepEqual(await keepableQuestion('t', 'r/1', answered.send), {
    canKeep: true,
    said,
    places: { project: { canWrite: false, name: 'Ipê', projectId: 'p' }, team: { canWrite: true } },
  })
  assert.equal(answered.sent[0]?.[1], '/teams/t/mexerica-saved-answers/question/r%2F1')
  assert.deepEqual(await keepableQuestion('t', 'r', server({ canKeep: false }).send), {
    canKeep: false,
    places: {},
  })
})
