import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseStorageCapabilities } from '../files/contract.ts'

import {
  parseBotDeletion,
  parseBotDeletionPreview,
  runBotDeletion,
  typedName,
} from '../../../shared/mexerica/bot-deletion.ts'

const PREVIEW = {
  name: 'Suporte',
  busy: false,
  deletes: {
    files: { count: 3, bytes: 2_500_000, onComputer: 1 },
    documents: { count: 2, bytes: 900, onComputer: 0 },
    messages: 12,
    topics: 1,
    triggers: 2,
    whatsapp: true,
  },
  keeps: { tasks: 4, groups: 1, documents: 1 },
}

test('only a server that says botDeletion offers it', () => {
  assert.equal(parseStorageCapabilities({ botStorage: true }).botDeletion, undefined)
  assert.equal(
    parseStorageCapabilities({ botStorage: true, botDeletion: 'yes' }).botDeletion,
    undefined,
  )
  assert.equal(parseStorageCapabilities({ botDeletion: true }).botDeletion, undefined)
  assert.equal(parseStorageCapabilities({ botStorage: true, botDeletion: true }).botDeletion, true)
})

test('asks in the team shown, and sends the name only to confirm', async () => {
  const sent: unknown[][] = []
  const request = async (...args: unknown[]) => {
    sent.push(args)
    if (args[0] === 'POST') return { deletion: { id: 'bot-1', name: 'Suporte', state: 'running' } }

    return String(args[1]).includes('deletions') ? { deletions: [] } : PREVIEW
  }

  await runBotDeletion(request, 'team-1', { kind: 'list' })
  await runBotDeletion(request, 'team-1', { kind: 'preview', sessionId: 'bot-1' })
  await runBotDeletion(request, 'team-1', { kind: 'confirm', sessionId: 'bot-1', name: 'Suporte' })
  assert.deepEqual(sent, [
    ['GET', '/agent/mexerica-bot-deletions?teamId=team-1'],
    ['GET', '/agent/bots/bot-1/mexerica-deletion?teamId=team-1'],
    ['POST', '/agent/bots/bot-1/mexerica-deletion?teamId=team-1', { name: 'Suporte' }],
  ])
  await assert.rejects(
    runBotDeletion(request, 'team-1', { kind: 'confirm', sessionId: '../other', name: 'x' }),
    /Invalid id/,
  )
  assert.equal(sent.length, 3)
})

test('space freed is told only for a finished deletion', () => {
  const base = { id: 'bot-1', name: 'Suporte' }

  assert.deepEqual(parseBotDeletion({ ...base, state: 'running', freed: { bytes: 9, files: 1 } }), {
    ...base,
    state: 'running',
  })
  assert.deepEqual(parseBotDeletion({ ...base, state: 'running', waiting: 'whatsapp' }), {
    ...base,
    state: 'running',
    waiting: 'other',
  })
  assert.equal(parseBotDeletion({ ...base, state: 'done' }), null)
  assert.equal(parseBotDeletion({ ...base, state: 'done', freed: { bytes: -1, files: 1 } }), null)
  assert.equal(
    parseBotDeletion({ ...base, name: '', state: 'done', freed: { bytes: 1, files: 1 } }),
    null,
  )
})

test('a preview that cannot be read whole is refused', () => {
  assert.equal(parseBotDeletionPreview(PREVIEW).files.bytes, 2_500_000)
  assert.equal(parseBotDeletionPreview(PREVIEW).documents.count, 2)
  assert.equal(parseBotDeletionPreview(PREVIEW).keepsDocuments, 1)
  assert.throws(() => parseBotDeletionPreview({ ...PREVIEW, keeps: {} }))
  // The person has to be told of the documents before confirming.
  assert.throws(() =>
    parseBotDeletionPreview({ ...PREVIEW, deletes: { ...PREVIEW.deletes, documents: undefined } }),
  )
  assert.throws(() => parseBotDeletionPreview({ ...PREVIEW, name: '' }))
  const { busy: _busy, ...unknown } = PREVIEW

  assert.equal(parseBotDeletionPreview(unknown).busy, true)
})

test('a name is read as it is seen', () => {
  assert.equal(typedName('  Joa\u0303o   Bot '), 'João Bot')
  assert.notEqual(typedName('suporte'), typedName('Suporte'))
})
