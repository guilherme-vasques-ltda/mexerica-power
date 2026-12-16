import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { addressedAgents } from './channel-router'
import { bestOption, JEV_MAX_BOTS, JEV_MAX_BYTES, jevPick, jevUsage } from './channel-router-jev'

import type { MessageMetadata } from '@/lib/agent/message-metadata'

const BOTS = ['ana', 'rui', 'leo']
const CHANNEL = { sessionId: 'channel', userId: 'owner', teamId: 'team' }
const saved = { router: { ...config.mexericaChannelRouter }, token: config.mexericaAiGateway.token }
const realFetch = globalThis.fetch
let memory = portabilityDb()
let sent: { url: string; init: RequestInit }[] = []
// The usage record cannot be written.
let usageDown = false
// The gateway answers with a redirect there.
let redirectTo: string | undefined
let answer: () => Response = () => Response.json({})

// The in-memory store has no indexes to create; `usageDown` fails the usage record.
useDb({
  db: () => ({
    ...memory,
    collection: (name: string) => ({
      createIndex: () => Promise.resolve(''),
      ...memory.collection(name),
      ...(usageDown && name === 'mexerica_channel_router_usage'
        ? { insertOne: () => Promise.reject(new Error('down')) }
        : {}),
    }),
  }),
})

const person: MessageMetadata = {
  version: 1,
  sender: { type: 'user', id: 'owner', displayName: 'Owner' },
  source: 'nuphos',
  sentAt: new Date().toISOString(),
}
const post = { text: 'Can someone deploy the site?', metadata: person }

const choice = (probabilities: Record<string, number>) => () =>
  Response.json({ answers: [{ id: 'answer', probabilities }] })

beforeEach(async () => {
  memory = portabilityDb()
  sent = []
  redirectTo = undefined
  Object.assign(config.mexericaChannelRouter, {
    enabled: true,
    url: 'https://gateway.ai.cloudflare.com/v1/a/g/typesafe/v1/systemone',
    model: 'jev-1.14.0',
    minConfidence: 0.6,
    dailyUsd: 1,
    usdPerMtok: 0.042,
  })
  config.mexericaAiGateway.token = 'gateway-token'
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, init })
    if (redirectTo) {
      if (init.redirect === 'error') throw new TypeError('unexpected redirect')
      sent.push({ url: redirectTo, init })
    }

    return answer()
  }) as typeof fetch
  for (const [sessionId, title] of [
    ['ana', 'Ana'],
    ['rui', 'Rui'],
    ['leo', 'Leo'],
  ] as const)
    await agentConversations().insertOne({
      sessionId,
      userId: `${sessionId}-owner`,
      teamId: 'team',
      title,
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    })
  await agentMessages().insertOne({
    sessionId: 'channel',
    userId: 'owner',
    index: 0,
    messageId: 'm0',
    role: 'user',
    parts: [{ type: 'text', text: 'The release is ready' }],
    metadata: person,
  } as never)
  // Stored before its Bots wake, as postChannelMessage does.
  await agentMessages().insertOne({
    sessionId: 'channel',
    userId: 'owner',
    index: 1,
    messageId: 'm1',
    role: 'user',
    parts: [{ type: 'text', text: post.text }],
    metadata: person,
  } as never)
})
afterEach(() => {
  globalThis.fetch = realFetch
})
afterAll(() => {
  Object.assign(config.mexericaChannelRouter, saved.router)
  config.mexericaAiGateway.token = saved.token
})

describe('Jev picks who answers a post the rule left open', () => {
  test('a confident pick wakes that Bot alone, and the record keeps numbers only', async () => {
    answer = choice({ '2. Rui': 0.9, '1. Ana': 0.05, everyone: 0.05 })

    expect(await addressedAgents(CHANNEL, BOTS, post)).toEqual(['rui'])
    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe(config.mexericaChannelRouter.url)
    const body = JSON.parse(sent[0]?.init.body as string) as {
      model: string
      state: string
      questions: { options: string[] }[]
    }

    expect(body.model).toBe('jev-1.14.0')
    expect(body.questions[0]?.options).toEqual(['1. Ana', '2. Rui', '3. Leo', 'nobody', 'everyone'])
    expect(body.state).toContain('Owner: The release is ready')
    expect(body.state).toContain('Newest post, Owner: Can someone deploy the site?')
    expect(new Headers(sent[0]?.init.headers).get('cf-aig-authorization')).toBe(
      'Bearer gateway-token',
    )
    const [usage] = await jevUsage().find({}).toArray()

    expect(usage).toMatchObject({
      teamId: 'team',
      userId: 'owner',
      channelId: 'channel',
      outcome: 'picked',
      candidates: 3,
      woken: 1,
    })
    expect(usage?.costUsd).toBeGreaterThan(0)
    expect(JSON.stringify(usage)).not.toContain('deploy')

    const [event] = await memory.collection('mexerica_usage_events').find({}).toArray()

    expect(event).toMatchObject({
      _id: `jev:${usage?._id}`,
      service: 'jev',
      model: 'jev-1.14.0',
      payerUserId: 'owner',
      teamId: 'team',
      keySource: 'ours',
      status: 'ok',
      units: { inputTokens: usage?.inputTokens },
    })
    expect(JSON.stringify(event)).not.toContain('deploy')
  })

  test('a usage record that cannot be written still leaves the metering event', async () => {
    answer = choice({ '1. Ana': 1 })
    usageDown = true
    try {
      await addressedAgents(CHANNEL, BOTS, post)
    } finally {
      usageDown = false
    }

    expect(await memory.collection('mexerica_usage_events').countDocuments({})).toBe(1)
  })

  test('“nobody” with confidence wakes no Bot', async () => {
    answer = choice({ nobody: 0.8, '1. Ana': 0.2 })

    expect(await addressedAgents(CHANNEL, BOTS, post)).toEqual([])
  })

  test('a low score, “everyone”, an error or an answer it cannot read wakes every Bot', async () => {
    for (const [reply, outcome] of [
      [choice({ '1. Ana': 0.5, '2. Rui': 0.5 }), 'low_confidence'],
      [choice({ everyone: 0.9 }), 'everyone'],
      [() => new Response('busy', { status: 429 }), 'failed'],
      [() => Response.json({ answers: [{ id: 'answer', probabilities: { Zed: 1 } }] }), 'failed'],
    ] as const) {
      answer = reply
      expect(await addressedAgents(CHANNEL, BOTS, post)).toEqual(BOTS)
      expect((await jevUsage().find({}).sort({ createdAt: -1 }).toArray()).at(0)?.outcome).toBe(
        outcome,
      )
      await jevUsage().deleteMany({})
    }
  })

  test('posts at once cannot pass the day’s cap together', async () => {
    answer = choice({ '1. Ana': 1 })
    await addressedAgents(CHANNEL, BOTS, post)
    const [first] = await jevUsage().find({}).toArray()

    config.mexericaChannelRouter.dailyUsd = (first?.costUsd ?? 0) * 2.5
    await memory.collection('mexerica_channel_router_counters').deleteMany({})
    await jevUsage().deleteMany({})
    sent = []
    await Promise.all([1, 2, 3, 4].map(() => addressedAgents(CHANNEL, BOTS, post)))

    expect(sent).toHaveLength(2)
    expect(await jevUsage().countDocuments({ outcome: 'capped' })).toBe(2)
  })

  test('a usage record that cannot be written wakes every Bot', async () => {
    answer = choice({ '1. Ana': 1 })
    usageDown = true
    try {
      expect(await addressedAgents(CHANNEL, BOTS, post)).toEqual(BOTS)
    } finally {
      usageDown = false
    }
  })

  test('the gateway neither logs nor caches the posts, and a redirect is never followed', async () => {
    answer = choice({ '1. Ana': 1 })
    await addressedAgents(CHANNEL, BOTS, post)
    const headers = new Headers(sent[0]?.init.headers)

    expect(headers.get('cf-aig-collect-log-payload')).toBe('false')
    expect(headers.get('cf-aig-skip-cache')).toBe('true')
    expect(sent[0]?.init.redirect).toBe('error')

    sent = []
    redirectTo = 'https://elsewhere.example/jev'
    expect(await addressedAgents(CHANNEL, BOTS, post)).toEqual(BOTS)
    expect(sent.map(({ url }) => url)).toEqual([config.mexericaChannelRouter.url])
  })

  test('posts and names are cut, so the request and its held cost have a ceiling', async () => {
    answer = choice({ '1. Ana': 1 })
    await agentConversations().updateOne({ sessionId: 'ana' }, { $set: { title: 'Ä'.repeat(500) } })
    const long = { ...post, text: 'ü'.repeat(5000) }

    await addressedAgents(CHANNEL, BOTS, long)
    const body = sent[0]?.init.body as string
    const [usage] = await jevUsage().find({}).toArray()

    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(JEV_MAX_BYTES)
    expect(body).not.toContain('ü'.repeat(401))
    expect(body).not.toContain('Ä'.repeat(61))
    expect(usage?.inputTokens).toBe(Buffer.byteLength(body))
  })

  test('a channel of more Bots than one choice holds is never asked', async () => {
    answer = choice({ '1. Ana': 1 })
    const many = Array.from({ length: JEV_MAX_BOTS + 1 }, (_, index) => `bot-${String(index)}`)

    expect(await addressedAgents(CHANNEL, many, post)).toEqual(many)
    expect(sent).toHaveLength(0)
  })

  test('a network failure wakes every Bot', async () => {
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch

    expect(await addressedAgents(CHANNEL, BOTS, post)).toEqual(BOTS)
  })

  test('past the day’s cap, it is not asked and every Bot wakes', async () => {
    config.mexericaChannelRouter.dailyUsd = 0.01
    await (
      memory.collection('mexerica_channel_router_counters') as never as {
        insertOne: (doc: unknown) => Promise<unknown>
      }
    ).insertOne({ _id: new Date().toISOString().slice(0, 10), usd: 0.01 })
    answer = choice({ '1. Ana': 1 })

    expect(await addressedAgents(CHANNEL, BOTS, post)).toEqual(BOTS)
    expect(sent).toHaveLength(0)
    expect((await jevUsage().find({}).toArray())[0]?.outcome).toBe('capped')
  })

  test('off, without the gateway token, or with fewer than 3 Bots, it is never asked', async () => {
    answer = choice({ '1. Ana': 1 })
    config.mexericaChannelRouter.enabled = false
    expect(await addressedAgents(CHANNEL, BOTS, post)).toEqual(BOTS)
    config.mexericaChannelRouter.enabled = true
    config.mexericaAiGateway.token = ''
    expect(await addressedAgents(CHANNEL, BOTS, post)).toEqual(BOTS)
    config.mexericaAiGateway.token = 'gateway-token'
    expect(await addressedAgents(CHANNEL, ['ana', 'rui'], post)).toEqual(['ana', 'rui'])
    expect(sent).toHaveLength(0)
    expect(await jevUsage().countDocuments({})).toBe(0)
  })

  test('a reply or @Name is decided by the rule and never asked', async () => {
    answer = choice({ '1. Ana': 1 })

    expect(await addressedAgents(CHANNEL, BOTS, { ...post, text: '@Leo deploy it' })).toEqual([
      'leo',
    ])
    expect(sent).toHaveLength(0)
  })
})

describe('reading the answer', () => {
  test('takes the likeliest known option, and nothing from an unknown shape', () => {
    const options = ['1. Ana', 'nobody']

    expect(
      bestOption(
        { answers: [{ id: 'answer', probabilities: { '1. Ana': 0.3, nobody: 0.7 } }] },
        options,
      ),
    ).toEqual(['nobody', 0.7])
    expect(
      bestOption({ answers: [{ id: 'answer', probabilities: { nobody: 2 } }] }, options),
    ).toBeUndefined()
    expect(bestOption(null, options)).toBeUndefined()
    expect(bestOption({ choice: 'nobody' }, options)).toBeUndefined()
  })
})

test('jevPick needs a team', async () => {
  expect(await jevPick({ ...CHANNEL, teamId: undefined }, BOTS, post)).toBeUndefined()
})

describe('a post with Bot chips never reaches Jev (MEP-792)', () => {
  const cite = (id: string, name: string, start: number, mode: 'wake' | 'reference') => ({
    id,
    displayName: name,
    start,
    end: start + name.length + 1,
    mode,
  })

  test('one that only cites wakes nobody, with no call, usage or metering', async () => {
    answer = choice({ everyone: 1 })
    const text = 'As @Rui found earlier'

    expect(
      await addressedAgents(CHANNEL, BOTS, {
        text,
        metadata: { ...person, botMentions: [cite('rui', 'Rui', 3, 'reference')] },
      }),
    ).toEqual([])
    expect(sent).toHaveLength(0)
    expect(await jevUsage().countDocuments({})).toBe(0)
    expect(await memory.collection('mexerica_usage_events').countDocuments({})).toBe(0)
  })

  test('one that wakes and cites wakes its chip alone, with no call', async () => {
    answer = choice({ everyone: 1 })
    const text = '@Ana, review what @Rui said'

    expect(
      await addressedAgents(CHANNEL, BOTS, {
        text,
        metadata: {
          ...person,
          botMentions: [cite('ana', 'Ana', 0, 'wake'), cite('rui', 'Rui', 18, 'reference')],
        },
      }),
    ).toEqual(['ana'])
    expect(sent).toHaveLength(0)
  })

  test('a citation stays silent whatever the Bot count or a Jev that is off', async () => {
    config.mexericaChannelRouter.enabled = false
    const metadata = { ...person, botMentions: [cite('rui', 'Rui', 0, 'reference')] }

    expect(await addressedAgents(CHANNEL, ['rui'], { text: '@Rui did it', metadata })).toEqual([])
    expect(
      await addressedAgents(CHANNEL, ['ana', 'rui'], { text: '@Rui did it', metadata }),
    ).toEqual([])
    expect(sent).toHaveLength(0)
  })

  test('a decision already stored is followed as it is', async () => {
    const metadata = { ...person, channelWakeAgentIds: ['leo'] }

    expect(await addressedAgents(CHANNEL, BOTS, { text: '@Ana hi', metadata })).toEqual(['leo'])
    expect(
      await addressedAgents(CHANNEL, BOTS, {
        text: 'hi',
        metadata: { ...person, channelWakeAgentIds: [] },
      }),
    ).toEqual([])
    expect(sent).toHaveLength(0)
  })
})
