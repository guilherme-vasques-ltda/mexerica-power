import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  parseBotPacks,
  parsePacksOffer,
  readBotPacks,
  readBotPacksOffer,
  saveBotPacks,
} from './client.ts'

import type { WhatsappRequest } from '../whatsapp/client.ts'

const refusal = (status: number) => Object.assign(new Error('refused'), { status })
const PACKS = {
  packs: [
    { id: 'mcp:deploy', kind: 'mcp', name: 'deploy', description: 'Ship', state: 'catalog' },
    {
      id: `mcp:${'a'.repeat(24)}`,
      kind: 'mcp',
      name: 'crm',
      description: 'Tools',
      state: 'always',
    },
  ],
}

function server(answer: (method: string, path: string, body?: unknown) => unknown) {
  const calls: { method: string; path: string; body?: unknown }[] = []
  const request: WhatsappRequest = async (method, path, body) => {
    calls.push({ method, path, body })

    return answer(method, path, body)
  }

  return { request, calls }
}

test('only a server announcing botPacks version 1 offers the section (new app, older server)', async () => {
  assert.equal(parsePacksOffer({ botPacks: { version: 1 } }), true)
  assert.equal(parsePacksOffer({}), false)
  assert.equal(parsePacksOffer({ botPacks: { version: 2 } }), false)
  const old = server(() => {
    throw refusal(404)
  })

  assert.equal(await readBotPacksOffer(old.request), false)
})

test('an older app never sends states: the read has no side effect', async () => {
  const s = server(() => PACKS)

  assert.equal((await readBotPacks(s.request, 'bot'))?.packs.length, 2)
  assert.deepEqual(
    s.calls.map((c) => c.method),
    ['GET'],
  )
})

test('a 404 on the bot is null, other failures throw', async () => {
  assert.equal(
    await readBotPacks(
      server(() => {
        throw refusal(404)
      }).request,
      'bot',
    ),
    null,
  )
  await assert.rejects(
    readBotPacks(
      server(() => {
        throw refusal(500)
      }).request,
      'bot',
    ),
  )
})

test('save sends catalog and off only, never always', async () => {
  const s = server(() => PACKS)
  const packs = parseBotPacks(PACKS)

  await saveBotPacks(s.request, 'bot', packs)
  assert.deepEqual(s.calls[0]?.body, { states: { 'mcp:deploy': 'catalog' } })
  assert.equal(s.calls[0]?.path, '/agent/mexerica-bot-packs/bots/bot/packs')
})

test('a server that lists the other kinds gets them named in the choice; an older one does not', async () => {
  const full = {
    ...PACKS,
    otherPacks: [
      { id: 'skill:notes', kind: 'skill', name: 'notes', description: 'Writes', state: 'off' },
    ],
  }
  const s = server(() => full)
  const list = parseBotPacks(full)

  assert.equal(list.packs.length, 3)
  await saveBotPacks(s.request, 'bot', list)
  assert.deepEqual(s.calls[0]?.body, {
    states: { 'mcp:deploy': 'catalog', 'skill:notes': 'off' },
    kinds: ['mcp', 'plugin', 'connector', 'skill'],
  })
  assert.equal(parseBotPacks(PACKS).allKinds, false)
  assert.throws(() =>
    parseBotPacks({ ...PACKS, otherPacks: [{ ...full.otherPacks[0], kind: 'x' }] }),
  )
})

test('a malformed answer or bot id is refused', async () => {
  assert.throws(() => parseBotPacks({ packs: [{ id: 1 }] }))
  assert.throws(() => parseBotPacks({}))
  await assert.rejects(readBotPacks(server(() => PACKS).request, '../x'))
})

test('each tab replaces only the kinds it edits and gets the full list back', async () => {
  const full = {
    ...PACKS,
    otherPacks: [
      { id: 'skill:notes', kind: 'skill', name: 'notes', description: 'Writes', state: 'off' },
      { id: 'skill:brief', kind: 'skill', name: 'brief', description: 'Reads', state: 'always' },
    ],
  }
  const s = server(() => full)
  const list = parseBotPacks(full)

  assert.deepEqual(await saveBotPacks(s.request, 'bot', list, 'skills'), list)
  assert.deepEqual(s.calls[0]?.body, { states: { 'skill:notes': 'off' }, kinds: ['skill'] })
  await saveBotPacks(s.request, 'bot', list, 'connections')
  assert.deepEqual(s.calls[1]?.body, {
    states: { 'mcp:deploy': 'catalog' },
    kinds: ['mcp', 'plugin', 'connector'],
  })
})
