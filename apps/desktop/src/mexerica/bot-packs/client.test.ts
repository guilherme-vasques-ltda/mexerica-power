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
    { id: 'skill:deploy', kind: 'skill', name: 'deploy', description: 'Ship', state: 'catalog' },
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

  assert.equal((await readBotPacks(s.request, 'bot'))?.length, 2)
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
  assert.deepEqual(s.calls[0]?.body, { states: { 'skill:deploy': 'catalog' } })
  assert.equal(s.calls[0]?.path, '/agent/mexerica-bot-packs/bots/bot/packs')
})

test('a malformed answer or bot id is refused', async () => {
  assert.throws(() => parseBotPacks({ packs: [{ id: 1 }] }))
  assert.throws(() => parseBotPacks({}))
  await assert.rejects(readBotPacks(server(() => PACKS).request, '../x'))
})
