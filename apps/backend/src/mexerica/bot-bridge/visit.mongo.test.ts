// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One visit of an external Agent over the real bridge, with made-up requests only.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { bridgeFixture } from './bridge-test-support'
import { VISIT_GUIDE } from './visit-guide'

import type { BridgeFixture, PairedBot } from './bridge-test-support'

type Client = PairedBot['client']
type Fetched = { room?: string; id: string; text: string }

/** What the copied instruction asks for: private first, then every room, each until more is false. */
async function visit(client: Client) {
  const fetched: Fetched[] = []
  const batches: number[] = []
  const drain = async (room?: string) => {
    for (;;) {
      const view = await client.checkIn(room)

      batches.push(view.waiting.length)
      for (const { request_id: id, text } of view.waiting) {
        fetched.push({ ...(room && { room }), id, text })
        expect(await client.reply(id, `Resposta: ${text}`, room)).toBe('applied')
      }
      if (!view.more) return view.pending_rooms ?? []
    }
  }

  for (const room of await drain()) await drain(room)

  return { fetched, batches }
}

/** The routine people saved before: one message at a time, until there are none left. */
async function savedRoutine(client: Client) {
  const fetched: Fetched[] = []
  const drain = async (room?: string) => {
    for (;;) {
      const { request, pending_rooms: rooms, next } = await client.pull(room)

      if (!request) return { rooms: rooms ?? [], next }
      fetched.push({ ...(room && { room }), id: request.id, text: request.question })
      expect(await client.reply(request.id, `Resposta: ${request.question}`, room)).toBe('applied')
    }
  }
  const { rooms, next } = await drain()

  for (const room of rooms) await drain(room)

  return { fetched, next }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('one visit of an external Agent', () => {
  let bridge: BridgeFixture

  beforeAll(async () => {
    bridge = await bridgeFixture(process.env.TEST_MONGODB_URI)
  })
  afterAll(() => bridge.clean())

  for (const provider of ['grok', 'muse', 'dots'] as const)
    test(`${provider} finds both rooms with an empty private chat and answers in each`, async () => {
      const bot = await bridge.pair(provider)
      const [pomar, horta] = [await bot.room('Pomar'), await bot.room('Horta')]
      const first = await bot.ask('Quantas mudas?', pomar)
      const second = await bot.ask('Qual canteiro?', horta)
      const { fetched } = await visit(bot.client)

      expect(fetched.map(({ id }) => id)).toEqual([first.id, second.id])
      expect(new Set(fetched.map(({ room }) => room)).size).toBe(2)
      expect(await bridge.replies(pomar)).toEqual([
        { id: first.id, text: 'Resposta: Quantas mudas?' },
      ])
      expect(await bridge.replies(horta)).toEqual([
        { id: second.id, text: 'Resposta: Qual canteiro?' },
      ])
      expect(await bridge.replies(bot.channel)).toEqual([])
      const back = await bot.ask('E na conversa privada?')

      expect((await visit(bot.client)).fetched).toEqual([
        { id: back.id, text: 'E na conversa privada?' },
      ])
      expect((await bot.client.checkIn()).pending_rooms).toBeUndefined()
    }, 60_000)

  test('a routine saved before the new instruction is led to the rooms by the server', async () => {
    const bot = await bridge.pair('grok')
    const room = await bot.room('Viveiro')

    expect(bot.client.guide()).toBe(VISIT_GUIDE)
    expect(await bot.client.pull()).toEqual({ request: null })
    const asked = await bot.ask('Chegou adubo?', room)
    const { fetched, next } = await savedRoutine(bot.client)

    expect(next).toContain('pending_rooms')
    expect(fetched.map(({ id }) => id)).toEqual([asked.id])
    expect(await bridge.replies(room)).toEqual([{ id: asked.id, text: 'Resposta: Chegou adubo?' }])
    expect(await bot.client.pull()).toEqual({ request: null })
  }, 60_000)

  for (const [amount, batches] of [
    [9, [0, 9]],
    [10, [0, 10, 0]],
    [11, [0, 10, 1]],
  ] as const)
    test(`${String(amount)} requests in a room are all answered, in order, once`, async () => {
      const bot = await bridge.pair('grok')
      const room = await bot.room(`Lote ${String(amount)}`)
      const asked: string[] = []

      for (let index = 0; index < amount; index++)
        asked.push((await bot.ask(`Pedido ${String(index)}`, room)).id)
      const seen = await visit(bot.client)

      expect(seen.batches).toEqual([...batches])
      expect(seen.fetched.map(({ id }) => id)).toEqual(asked)
      expect((await bridge.replies(room)).map(({ id }) => id)).toEqual(asked)
    }, 60_000)

  test('answers out of order, repeated, to the wrong room or unknown never land elsewhere', async () => {
    const bot = await bridge.pair('grok')
    const [pomar, horta] = [await bot.room('Pomar'), await bot.room('Horta')]
    const first = await bot.ask('Primeira', pomar)
    const second = await bot.ask('Segunda', pomar)
    const other = await bot.ask('Outra Sala', horta)
    const [pomarRef = '', hortaRef = ''] = (await bot.client.checkIn()).pending_rooms ?? []

    await bot.client.checkIn(pomarRef)
    expect(await bot.client.reply(other.id, 'Cedo demais', hortaRef)).toBe('rejected')
    await bot.client.checkIn(hortaRef)
    expect(await bot.client.reply(first.id, 'Sala errada', hortaRef)).toBe('rejected')
    expect(await bot.client.reply(first.id, 'Sem Sala')).toBe('rejected')
    expect(await bot.client.reply(crypto.randomUUID(), 'Desconhecido', pomarRef)).toBe('rejected')
    expect(await bot.client.reply(second.id, 'B', pomarRef)).toBe('applied')
    expect(await bot.client.reply(first.id, 'A', pomarRef)).toBe('applied')
    expect(await bot.client.reply(first.id, 'A', pomarRef)).toBe('duplicate')
    expect(await bot.client.reply(first.id, 'Outro texto', pomarRef)).toBe('conflict')
    expect(await bridge.replies(pomar)).toEqual([
      { id: second.id, text: 'B' },
      { id: first.id, text: 'A' },
    ])
    expect(await bridge.replies(horta)).toEqual([])
  }, 60_000)

  test('a paused room and a removed one leave the visit at once', async () => {
    const bot = await bridge.pair('grok')
    const [paused, removed] = [await bot.room('Pausada'), await bot.room('Removida')]

    await bot.ask('Antes da pausa', paused)
    const late = await bot.ask('Antes da remoção', removed)
    const [pausedRef = '', removedRef = ''] = (await bot.client.checkIn()).pending_rooms ?? []

    await bridge.owner({ kind: 'pause', id: bot.id, channel: paused, paused: true })
    expect((await bot.client.checkIn()).pending_rooms).toEqual([removedRef])
    await expect(bot.client.checkIn(pausedRef)).rejects.toThrow('refused')
    await bot.client.checkIn(removedRef)
    await bridge.owner({ kind: 'revoke', id: bot.id, channel: removed })
    await expect(bot.client.reply(late.id, 'Tarde', removedRef)).rejects.toThrow('refused')
    expect(await visit(bot.client)).toEqual({ fetched: [], batches: [0] })
    expect([...(await bridge.replies(paused)), ...(await bridge.replies(removed))]).toEqual([])
    await bridge.owner({ kind: 'revoke', id: bot.id })
    await expect(bot.client.checkIn()).rejects.toThrow()
  }, 60_000)
})
