import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createOIncognito,
  parseArchived,
  parsePreview,
  parseProvisioned,
  parseReservedOffer,
  previewOIncognito,
  readReserved,
  readReservedArchived,
  readReservedOffer,
  setReserved,
} from './client.ts'

import type { ReservedRequest } from './client.ts'

const BOT = 'a'.repeat(24)
const TEAM = 'b'.repeat(24)

const PLAN = {
  name: 'OIncognito',
  reserved: true,
  instructions: 'Keep what the owner says to yourself.',
  permissions: 'auto-mode',
}

function recorder(answer: unknown) {
  const calls: { method: string; path: string; body?: unknown }[] = []
  const request: ReservedRequest = async (method, path, body) => {
    calls.push({ method, path, body })

    if (answer instanceof Error) throw answer

    return answer
  }

  return { calls, request }
}

test('the offer is true only for reservedBots: 1, and any failure or older server hides it', async () => {
  assert.equal(parseReservedOffer({ reservedBots: 1 }), true)
  assert.equal(parseReservedOffer({ reservedBots: 2 }), false)
  assert.equal(parseReservedOffer({}), false)
  assert.equal(
    await readReservedOffer(async () => {
      throw Object.assign(new Error('not found'), { status: 404 })
    }),
    false,
  )
  const { calls, request } = recorder({ reservedBots: 1 })

  assert.equal(await readReservedOffer(request), true)
  assert.deepEqual(calls, [
    { method: 'GET', path: '/mexerica-reserved/capabilities', body: undefined },
  ])
})

test('turning it on sends only reserved, and releasing sends the confirmation with it', async () => {
  const on = recorder({ reserved: true })

  assert.deepEqual(await setReserved(on.request, TEAM, BOT, { reserved: true }), { reserved: true })
  assert.deepEqual(on.calls, [
    {
      method: 'PUT',
      path: `/mexerica-reserved/bots/${BOT}?teamId=${TEAM}`,
      body: { reserved: true },
    },
  ])
  const off = recorder({ reserved: false })

  await setReserved(off.request, TEAM, BOT, { reserved: false, confirmRelease: true })
  assert.deepEqual(off.calls[0]?.body, { reserved: false, confirmRelease: true })
})

test('an id that could change the path never reaches the request', async () => {
  const { calls, request } = recorder({ reserved: true })

  await assert.rejects(setReserved(request, TEAM, '../x', { reserved: true }))
  await assert.rejects(readReserved(request, 'a/b', BOT))
  await assert.rejects(readReservedArchived(request, 'a?b'))
  assert.deepEqual(calls, [])
})

test('reading a Bot answers null on 404 (older server, mode off, not the caller’s Bot) and throws on other errors', async () => {
  assert.equal(await readReserved(recorder({ reserved: true }).request, TEAM, BOT), true)
  assert.equal(await readReserved(recorder({ reserved: false }).request, TEAM, BOT), false)
  assert.equal(
    await readReserved(recorder(Object.assign(new Error('x'), { status: 404 })).request, TEAM, BOT),
    null,
  )
  await assert.rejects(
    readReserved(recorder(Object.assign(new Error('x'), { status: 500 })).request, TEAM, BOT),
  )
})

test('the preview must be reserved and in Auto Mode, or it is refused', () => {
  assert.deepEqual(parsePreview({ plan: PLAN, exists: false, sessionId: null }), {
    plan: PLAN,
    exists: false,
    sessionId: null,
  })
  assert.equal(parsePreview({ plan: PLAN, exists: true, sessionId: BOT }).sessionId, BOT)
  assert.throws(() => parsePreview({ plan: { ...PLAN, reserved: false } }))
  assert.throws(() => parsePreview({ plan: { ...PLAN, permissions: 'full-access' } }))
  assert.throws(() => parsePreview({ plan: { ...PLAN, instructions: '' } }))
  assert.throws(() => parsePreview({ plan: PLAN, sessionId: '../x' }))
})

test('previewing and creating send the language, and creating answers the Bot and whether it is new', async () => {
  const preview = recorder({ plan: PLAN, exists: false, sessionId: null })

  await previewOIncognito(preview.request, TEAM, 'pt-BR')
  assert.deepEqual(preview.calls, [
    {
      method: 'POST',
      path: `/mexerica-reserved/oincognito/preview?teamId=${TEAM}`,
      body: { locale: 'pt-BR' },
    },
  ])
  const create = recorder({ sessionId: BOT, created: true })

  assert.deepEqual(await createOIncognito(create.request, TEAM, 'pt-BR'), {
    sessionId: BOT,
    created: true,
  })
  assert.equal(create.calls[0]?.path, `/mexerica-reserved/oincognito?teamId=${TEAM}`)
  assert.deepEqual(parseProvisioned({ sessionId: BOT, created: false }), {
    sessionId: BOT,
    created: false,
  })
  assert.throws(() => parseProvisioned({ created: true }))
})

test('the archived list keeps only the name and the date, and refuses a malformed answer', () => {
  assert.deepEqual(
    parseArchived({
      bots: [{ sessionId: BOT, title: 'Diary', archivedAt: '2026-12-01T10:00:00.000Z', extra: 1 }],
    }),
    [{ sessionId: BOT, title: 'Diary', archivedAt: '2026-12-01T10:00:00.000Z' }],
  )
  assert.deepEqual(parseArchived({ bots: [] }), [])
  assert.throws(() => parseArchived({}))
  assert.throws(() => parseArchived({ bots: [{ sessionId: BOT, title: '' }] }))
})
