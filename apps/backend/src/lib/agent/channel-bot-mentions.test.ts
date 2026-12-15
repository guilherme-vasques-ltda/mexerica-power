import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import {
  botMentionIntent,
  maskBotMentions,
  MAX_BOT_MENTIONS,
  parseBotMentions,
} from './channel-bot-mention-types'
import { resolveChannelBotMentions } from './channel-bot-mentions'
import { agentConversations } from './db/shared'

let memory = portabilityDb()
let finds = 0

useDb({
  db: () => ({
    ...memory,
    collection: (name: string) => {
      const collection = memory.collection(name)

      return {
        ...collection,
        find: (...args: Parameters<typeof collection.find>) => {
          finds++

          return collection.find(...args)
        },
      }
    },
  }),
})

const CHANNEL = { teamId: 'team', agentSessionIds: ['berga', 'pesquisa', 'twin', 'emoji'] }
const TEXT = '@Berga, revise o que o @Pesquisa respondeu'

async function seed(sessionId: string, title: string, teamId = 'team') {
  await agentConversations().insertOne({
    sessionId,
    userId: `${sessionId}-owner`,
    teamId,
    title,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
  })
}

beforeEach(async () => {
  memory = portabilityDb()
  finds = 0
  await seed('berga', 'Berga')
  await seed('pesquisa', ' Pesquisa ')
  await seed('twin', 'Pesquisa')
  await seed('emoji', '🍊 Laranja')
  await seed('outsider', 'Outsider', 'other-team')
})

const resolve = (claimed: unknown, text = TEXT, channel = CHANNEL) =>
  resolveChannelBotMentions(channel, text, claimed)

describe('resolving the Bot chips a person posted', () => {
  test('nothing claimed is nothing, with no query', async () => {
    expect(await resolve(undefined)).toEqual([])
    expect(await resolve(null)).toEqual([])
    expect(await resolve([])).toEqual([])
    expect(finds).toBe(0)
  })

  test('names each occurrence by the server, in text order, an absent mode a wake', async () => {
    expect(
      await resolve([
        { id: 'pesquisa', start: 23, end: 32, mode: 'reference', displayName: 'Impostor' },
        { id: 'berga', start: 0, end: 6 },
      ]),
    ).toEqual([
      { id: 'berga', displayName: 'Berga', start: 0, end: 6, mode: 'wake' },
      { id: 'pesquisa', displayName: 'Pesquisa', start: 23, end: 32, mode: 'reference' },
    ])
    expect(finds).toBe(1)
  })

  test('keeps each occurrence of a Bot, and tells Bots with the same title apart by id', async () => {
    const text = '@Pesquisa, compare com o que @Pesquisa respondeu'

    expect(
      await resolve(
        [
          { id: 'pesquisa', start: 0, end: 9, mode: 'wake' },
          { id: 'twin', start: 29, end: 38, mode: 'reference' },
        ],
        text,
      ),
    ).toMatchObject([
      { id: 'pesquisa', mode: 'wake' },
      { id: 'twin', mode: 'reference' },
    ])
  })

  test('counts offsets in UTF-16 units, as the Desktop does', async () => {
    const text = '👋 @🍊 Laranja olhe'

    expect(await resolve([{ id: 'emoji', start: 3, end: 14, mode: 'reference' }], text)).toEqual([
      { id: 'emoji', displayName: '🍊 Laranja', start: 3, end: 14, mode: 'reference' },
    ])
  })

  test.each([
    ['not a list', { id: 'berga' }],
    ['an entry that is no object', ['berga']],
    ['no id', [{ start: 0, end: 6 }]],
    ['an unknown mode', [{ id: 'berga', start: 0, end: 6, mode: 'silent' }]],
    ['a null mode', [{ id: 'berga', start: 0, end: 6, mode: null }]],
    ['a negative offset', [{ id: 'berga', start: -1, end: 6 }]],
    ['a fractional offset', [{ id: 'berga', start: 0.5, end: 6 }]],
    ['a range past the text', [{ id: 'berga', start: 0, end: 999 }]],
    ['an empty range', [{ id: 'berga', start: 3, end: 3 }]],
    ['a range that reads another name', [{ id: 'berga', start: 23, end: 32 }]],
    [
      'ranges that overlap',
      [
        { id: 'berga', start: 0, end: 6 },
        { id: 'berga', start: 5, end: 11 },
      ],
    ],
    ['a Bot outside the channel', [{ id: 'outsider', start: 0, end: 6 }]],
  ])('refuses %s', async (_, claimed) => {
    await expect(resolve(claimed)).rejects.toMatchObject({ status: 400, code: 'invalid_request' })
  })

  test('refuses a Bot of the channel from another team, and too many occurrences', async () => {
    await expect(
      resolve([{ id: 'outsider', start: 0, end: 9 }], '@Outsider hi', {
        teamId: 'team',
        agentSessionIds: ['outsider'],
      }),
    ).rejects.toMatchObject({ status: 400 })
    const many = Array.from({ length: MAX_BOT_MENTIONS + 1 }, () => ({
      id: 'berga',
      start: 0,
      end: 6,
    }))

    await expect(resolve(many)).rejects.toMatchObject({ status: 400 })
  })
})

describe('reading chips back', () => {
  test('a stored chip with no mode wakes; a malformed one is dropped', () => {
    expect(
      parseBotMentions([
        { id: 'a', displayName: 'A', start: 0, end: 2 },
        { id: 'b', displayName: 'B', start: 3, end: 5, mode: 'reference' },
        { id: 'c', displayName: 'C', start: 5, end: 3 },
        { id: 'd', displayName: 'D', start: 0, end: 2, mode: 'loud' },
        null,
      ]),
    ).toEqual([
      { id: 'a', displayName: 'A', start: 0, end: 2, mode: 'wake' },
      { id: 'b', displayName: 'B', start: 3, end: 5, mode: 'reference' },
    ])
    expect(parseBotMentions('nope')).toBeUndefined()
    expect(parseBotMentions([])).toBeUndefined()
  })

  test('a wake anywhere wins, whatever the order', () => {
    const intent = (...modes: ('wake' | 'reference')[]) => {
      const { wake, referenceOnly } = botMentionIntent(modes.map((mode) => ({ id: 'b', mode })))

      return { wake: [...wake], referenceOnly: [...referenceOnly] }
    }

    expect(intent('reference', 'wake')).toEqual({ wake: ['b'], referenceOnly: [] })
    expect(intent('wake', 'reference')).toEqual({ wake: ['b'], referenceOnly: [] })
    expect(intent('reference', 'reference')).toEqual({ wake: [], referenceOnly: ['b'] })
    expect(intent('wake', 'wake')).toEqual({ wake: ['b'], referenceOnly: [] })
  })

  test('masking blanks exactly the chips, keeping every offset', () => {
    const masked = maskBotMentions(TEXT, [
      { start: 0, end: 6 },
      { start: 23, end: 32 },
    ])

    expect(masked).toBe('      , revise o que o           respondeu')
    expect(masked).toHaveLength(TEXT.length)
  })
})
