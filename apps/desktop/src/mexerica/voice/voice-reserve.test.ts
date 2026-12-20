import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  areaBatchBody,
  areaChangeBody,
  savedWithReserve,
  viewWithReserve,
} from '../../../shared/mexerica/voice/bot-area-wire.ts'
import {
  activeReserve,
  parseReserveOffer,
  reserveRequest,
} from '../../../shared/mexerica/voice/voice-reserve.ts'

const choice = { provider: 'google', model: 'gemini-3.8-flash-tts', voice: 'Charon' } as const
const value = { primaryProvider: 'elevenlabs', choice, acceptedNoticeVersion: 1 } as const
const active = { primaryProvider: 'elevenlabs', choice, active: true, noticeVersion: 1 } as const
const rawOffer = {
  version: 1,
  noticeVersion: 1,
  readAloud: { primary: ['elevenlabs', 'meta'], secondary: ['google'] },
  dictation: { primary: ['meta'], secondary: ['deepgram'] },
}

test('reserve only opens on a known version, with different offered services and never for Muse', () => {
  assert.equal(parseReserveOffer({ ...rawOffer, version: 2 }), undefined)
  assert.equal(parseReserveOffer({ ...rawOffer, noticeVersion: 2 }), undefined)
  assert.deepEqual(parseReserveOffer(rawOffer), {
    version: 1,
    noticeVersion: 1,
    readAloud: { primary: ['elevenlabs'], secondary: ['google'] },
  })
})

test('the opt-in comes from an active revision for this exact provider pair and current notice', () => {
  const offer = parseReserveOffer(rawOffer)
  const state = { value: active, revision: 'current' }

  assert.deepEqual(activeReserve('readAloud', offer, state, 'elevenlabs'), {
    revision: 'current',
    provider: 'google',
  })
  assert.equal(activeReserve('readAloud', offer, state, 'openai'), undefined)
  assert.equal(
    activeReserve(
      'readAloud',
      offer,
      { ...state, value: { ...active, active: false } },
      'elevenlabs',
    ),
    undefined,
  )
  assert.equal(
    activeReserve(
      'readAloud',
      offer,
      { ...state, value: { ...active, noticeVersion: 2 } },
      'elevenlabs',
    ),
    undefined,
  )
  assert.equal(reserveRequest(undefined), undefined)
  assert.deepEqual(reserveRequest('current'), { reserveVersion: 1, reserveRevision: 'current' })
})

test('ordinary Bot writes omit the reserve; only versioned reading accepts it, with separate notice', () => {
  const write = { reserve: { ...value, token: 'ignored' }, ifRevision: 'current' }

  assert.equal(areaChangeBody('readAloud', write, undefined), undefined)
  assert.equal(areaChangeBody('live', write, 1), undefined)
  assert.equal(
    areaChangeBody('readAloud', { ...write, reserve: { ...value, acceptedNoticeVersion: 2 } }, 1),
    undefined,
  )
  assert.deepEqual(areaChangeBody('readAloud', write, 1), { reserve: value, ifRevision: 'current' })
  assert.deepEqual(areaChangeBody('readAloud', { reserve: null, ifRevision: 'current' }, 1), {
    reserve: null,
    ifRevision: 'current',
  })
  assert.deepEqual(areaChangeBody('readAloud', { value: null, ifRevision: 'current' }, 1), {
    value: null,
    ifRevision: 'current',
  })
  const bots = [{ botId: 'bot-1', ifRevision: 'current' }]

  assert.deepEqual(areaBatchBody('readAloud', { reserve: value, bots }, 1), {
    reserve: value,
    bots,
  })
  assert.equal(
    areaBatchBody('readAloud', { reserve: value, bots: [...bots, ...bots] }, 1),
    undefined,
  )
})

test('unversioned reads do not consume reserve fields; a versioned receipt preserves its prior setting', () => {
  const view = {
    value: { enabled: true, choice: null },
    revision: 'new',
    inherited: false,
    reserve: null,
  }
  const raw = { view, before: null, beforeReserve: active }

  assert.equal(viewWithReserve('readAloud', { ...view, reserve: active })?.reserve, undefined)
  assert.deepEqual(savedWithReserve('readAloud', raw, 1), raw)
  assert.equal(savedWithReserve('readAloud', raw)?.beforeReserve, undefined)
})
