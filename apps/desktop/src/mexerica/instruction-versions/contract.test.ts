import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  deleteVersion,
  listVersions,
  readVersion,
  restoreVersion,
} from '../../../electron/mexerica/instruction-versions.ts'
import {
  readInstructionVersionDeleteOffer,
  readInstructionVersionsOffer,
} from '../../../shared/mexerica/instruction-versions.ts'

const bot = { teamId: 'team', sessionId: 'bot/1' }
const base = '/agent/conversations/bot%2F1/instructions/versions'

/** Answers with what the server's versions.mongo.test.ts pins, and keeps what was asked. */
function server(answer: unknown) {
  const sent: unknown[][] = []

  return {
    sent,
    send: (async (...args: unknown[]) => {
      sent.push(args)

      return answer
    }) as never,
  }
}

test('only a server announcing version one shows the versions', async () => {
  for (const features of [null, {}, { instructionVersions: true }, { instructionVersions: 2 }])
    assert.equal(await readInstructionVersionsOffer(async () => features), false)
  assert.equal(
    await readInstructionVersionsOffer(async () => {
      throw new Error('404')
    }),
    false,
  )
  assert.equal(await readInstructionVersionsOffer(async () => ({ instructionVersions: 1 })), true)
})

test('the list comes newest first, with what this app knows of each version', async () => {
  const { sent, send } = server({
    items: [
      { revision: 1, source: 'earlier' },
      { revision: 3, source: 'a newer way', createdAt: '2026-12-22T10:00:00.000Z' },
      { revision: 2, source: 'person', createdAt: '2026-12-21T10:00:00.000Z' },
      { revision: 'x' },
    ],
  })

  assert.deepEqual(await listVersions(bot, send), [
    { revision: 3, createdAt: '2026-12-22T10:00:00.000Z' },
    { revision: 2, source: 'person', createdAt: '2026-12-21T10:00:00.000Z' },
    { revision: 1, source: 'earlier' },
  ])
  assert.deepEqual(sent[0]?.slice(0, 2), ['GET', `${base}?teamId=team`])
  await assert.rejects(listVersions(bot, server({}).send))
})

test('one version comes with its text', async () => {
  const { sent, send } = server({ item: { revision: 1, source: 'earlier', instructions: 'Hi' } })

  assert.deepEqual(await readVersion({ ...bot, revision: 1 }, send), {
    revision: 1,
    source: 'earlier',
    instructions: 'Hi',
  })
  assert.deepEqual(sent[0]?.slice(0, 2), ['GET', `${base}/1?teamId=team`])
  await assert.rejects(readVersion({ ...bot, revision: 1 }, server({ item: { revision: 1 } }).send))
})

test('a restore is sent once, with the newest version on screen', async () => {
  const { sent, send } = server({ instructions: 'Hi', revision: 4 })

  assert.deepEqual(await restoreVersion({ ...bot, revision: 1, expectedRevision: 3 }, send), {
    instructions: 'Hi',
    revision: 4,
  })
  assert.deepEqual(sent[0]?.slice(0, 3), [
    'POST',
    `${base}/1/restore`,
    { expectedRevision: 3, teamId: 'team' },
  ])
  assert.equal((sent[0]?.[3] as { retry: boolean }).retry, false)
})

test('only a server that erases versions offers it, and one version is asked for once', async () => {
  for (const features of [null, { instructionVersions: 1 }, { instructionVersionDelete: true }])
    assert.equal(await readInstructionVersionDeleteOffer(async () => features), false)
  assert.equal(
    await readInstructionVersionDeleteOffer(async () => ({ instructionVersionDelete: 1 })),
    true,
  )
  const { sent, send } = server({ deleted: true })

  await deleteVersion({ ...bot, revision: 2 }, send)
  assert.deepEqual(sent[0]?.slice(0, 3), ['DELETE', `${base}/2?teamId=team`, undefined])
  assert.equal((sent[0]?.[3] as { retry: boolean }).retry, false)
})
