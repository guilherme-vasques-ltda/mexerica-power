import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { matchPackageRoutines } from './routine-checks'

const ROUTINE_KEYS = ['rascunhos-do-dia', 'voz-em-dia']
const botId = 'humanana-agent'
const [draftsKey, voiceKey] = ROUTINE_KEYS as [string, string]
const batch = 'a'.repeat(64)
const drafts = {
  _id: new ObjectId(),
  name: 'Drafts to review before closing',
  enabled: true,
  dedupeKey: `bot-import:${batch}:bot:humanana:${draftsKey}`,
}
const voice = {
  _id: new ObjectId(),
  name: 'Monthly review',
  enabled: false,
  dedupeKey: `bot-import:package:${botId}:bot:humanana:${voiceKey}`,
}

test('checks the current name and state by import identity, including routines from updates', () => {
  const imported = new Set([drafts._id.toHexString(), voice._id.toHexString()])

  expect(matchPackageRoutines(ROUTINE_KEYS, botId, [drafts, voice], imported)).toEqual([
    { key: draftsKey, state: 'on', id: drafts._id.toHexString(), name: drafts.name },
    { key: voiceKey, state: 'off', id: voice._id.toHexString(), name: voice.name },
  ])
})

test('a matching name, a caller-supplied key and an update key for another Bot do not verify a routine', () => {
  const wrongBot = { ...voice, dedupeKey: `bot-import:package:other:bot:humanana:${voiceKey}` }
  const named = { ...drafts, _id: new ObjectId(), dedupeKey: undefined }
  const imported = new Set([named._id.toHexString(), wrongBot._id.toHexString()])

  expect(matchPackageRoutines(ROUTINE_KEYS, botId, [drafts, named, wrongBot], imported)).toEqual([
    { key: draftsKey, state: 'unverified' },
    { key: voiceKey, state: 'unverified' },
  ])
})

test('multiple verified matches leave the routine unverified', () => {
  const duplicate = {
    ...drafts,
    _id: new ObjectId(),
    dedupeKey: `bot-import:${'b'.repeat(64)}:bot:humanana:${draftsKey}`,
  }
  const imported = new Set([drafts._id.toHexString(), duplicate._id.toHexString()])

  expect(matchPackageRoutines([draftsKey], botId, [drafts, duplicate], imported)).toEqual([
    { key: draftsKey, state: 'unverified' },
  ])
})
