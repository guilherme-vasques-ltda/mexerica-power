import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  adjustInterview,
  cancelInterview,
  listInterviews,
  reviewInterview,
  startInterview,
  suggestInterviews,
} from '../../../electron/mexerica/bot-interview.ts'
import { readBotInterviewOffer } from '../../../shared/mexerica/bot-interview.ts'

const bot = { teamId: 'team/1', sessionId: 'bot/1' }
const tried = { title: 'Late', prompt: 'Where is it?', watch: 'Asks the number' }
// The shape the server's routes.mongo.test.ts pins.
const item = {
  ...tried,
  id: 'one',
  status: 'answered',
  answer: 'Which order?',
  current: true,
  createdAt: '2026-12-23T12:00:00.000Z',
}
const known = { ...tried, id: 'one', status: 'answered', answer: 'Which order?', current: true }

function server(answer: unknown) {
  const sent: unknown[][] = []
  const send = (async (...args: unknown[]) => {
    sent.push(args)

    return answer
  }) as never

  return { sent, send }
}

test('only a server announcing version one offers the interview', async () => {
  for (const features of [null, {}, { botInterview: true }, { botInterview: 2 }])
    assert.equal(await readBotInterviewOffer(async () => features), false)
  assert.equal(
    await readBotInterviewOffer(async () => {
      throw new Error('offline')
    }),
    false,
  )
  assert.equal(await readBotInterviewOffer(async () => ({ botInterview: 1 })), true)
})

test('a case is sent once with its id, and never retried by itself', async () => {
  const { sent, send } = server({ item })

  assert.deepEqual(await startInterview({ ...bot, id: 'one', ...tried }, send), known)
  assert.deepEqual(sent[0]?.slice(0, 3), [
    'POST',
    '/agent/conversations/bot%2F1/interviews',
    { id: 'one', ...tried, teamId: 'team/1' },
  ])
  assert.equal((sent[0]?.[3] as { retry: boolean }).retry, false)
})

test('each action goes to its own path with only what the server takes', async () => {
  const { sent, send } = server({ item })
  const ref = { ...bot, id: 'one' }

  await cancelInterview(ref, send)
  await reviewInterview({ ...ref, verdict: 'passed' }, send)
  const adjusting = server({ instructions: 'a', proposed: 'b' })

  assert.deepEqual(await adjustInterview({ ...ref, note: 'shorter' }, adjusting.send), {
    instructions: 'a',
    proposed: 'b',
  })
  const suggesting = server({ items: [tried, { title: 1 }] })

  assert.deepEqual(await suggestInterviews({ ...bot, locale: 'pt-BR' }, suggesting.send), [tried])
  assert.deepEqual(
    [...sent, ...adjusting.sent, ...suggesting.sent].map(([, path, body]) => [
      String(path).split('/interviews')[1],
      body,
    ]),
    [
      ['/one/cancel', { teamId: 'team/1' }],
      ['/one/review', { verdict: 'passed', note: undefined, teamId: 'team/1' }],
      ['/one/adjust', { note: 'shorter', teamId: 'team/1' }],
      ['/suggest', { locale: 'pt-BR', teamId: 'team/1' }],
    ],
  )
})

test('a list reads what it knows, and an answer it cannot read is an error', async () => {
  const { sent, send } = server({
    supported: true,
    items: [item, { ...item, id: 'two', status: 'paused' }, { ...item, id: 'three', failure: 'x' }],
  })

  assert.deepEqual(await listInterviews(bot, send), {
    supported: true,
    items: [known, { ...known, id: 'three' }],
  })
  assert.equal(sent[0]?.[1], '/agent/conversations/bot%2F1/interviews?teamId=team%2F1')
  for (const strange of [null, {}, { items: 'no' }])
    await assert.rejects(listInterviews(bot, server(strange).send), /Unreadable/)
  await assert.rejects(cancelInterview({ ...bot, id: 'one' }, server({}).send), /Unreadable/)
})
