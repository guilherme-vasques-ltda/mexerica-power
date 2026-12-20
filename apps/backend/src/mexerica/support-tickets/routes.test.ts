import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { issueBody } from './issue'
import { createSupportTicketRoutes } from './routes'
import { memoryReportStore } from './test-doubles'

import type { SupportRouteDeps } from './routes'
import type { NewReport } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'

const ANA = 'user-ana'
const segment = (marker: number, payload: number[]) => [
  0xff,
  marker,
  (payload.length + 2) >> 8,
  (payload.length + 2) & 0xff,
  ...payload,
]
const EXIF = segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, 7])
const SCAN = [...segment(0xda, [1]), 5, 0xff, 0xd9]
const shot = (fill = 0, size = 0) =>
  Buffer.from([0xff, 0xd8, ...EXIF, ...segment(0xdb, Array<number>(size).fill(fill)), ...SCAN])
const T0 = Date.UTC(2026, 11, 17, 12)
const MIN = 60_000

type Caller = { cliToken?: boolean; agentRun?: boolean; conversation?: boolean; userId?: string }

const draft = (userId = ANA): NewReport => ({
  userId,
  teamId: 'team-1',
  sessionId: 'chat-1',
  origin: 'bot',
  kind: 'bug',
  title: 'The chat froze',
  description: 'After sending a message the chat stopped scrolling for good.',
  runtime: 'claude-code',
})

function setup(over: Partial<SupportRouteDeps> = {}, caller: Caller = {}) {
  const { store, docs, images, pending } = memoryReportStore()
  const clock = { at: T0 }
  const issues: string[] = []
  const root = new Hono<{ Variables: AuthVariables }>()

  root.onError(errorHandler)
  root.use('*', async (c, next) => {
    c.set('userId', caller.userId ?? ANA)
    c.set('sessionId', 'web')
    if (caller.cliToken) c.set('cliToken', { id: 't', kind: 'agent' } as never)
    if (caller.agentRun) c.set('agentRun', true)
    if (caller.conversation) c.set('previewConversationOwnerUserId', ANA)
    await next()
  })
  root.route(
    '/',
    createSupportTicketRoutes({
      store,
      available: () => true,
      now: () => new Date(clock.at),
      createIssue: (report) => {
        issues.push(report._id.toHexString())

        return Promise.resolve({
          state: 'created',
          identifier: 'MEP-1',
          url: 'https://linear.example/MEP-1',
        })
      },
      ...over,
    }),
  )
  const propose = async (userId = ANA) =>
    (await store.create(draft(userId), new Date(clock.at), 60 * MIN))._id.toHexString()
  const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
    root.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })

  return { root, store, docs, images, pending, clock, issues, propose, post }
}

describe('capabilities', () => {
  test('announced only where the server takes reports', async () => {
    expect(await (await setup().root.request('/mexerica-support/capabilities')).json()).toEqual({
      supportTickets: 4,
    })
    const off = setup({ available: () => false })

    expect(await (await off.root.request('/mexerica-support/capabilities')).json()).toEqual({})
    expect((await off.post(`/mexerica-support/reports/${'a'.repeat(24)}/send`)).status).toBe(404)
  })
})

describe('the person sends their card', () => {
  test('sent once with the app facts, becomes a ticket and an issue', async () => {
    const { post, propose, docs, issues, root } = setup()
    const id = await propose()
    const response = await post(
      `/mexerica-support/reports/${id}/send`,
      { platform: 'macos' },
      { 'X-Atlas-Client': 'nuphos-desktop/0.172.0' },
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ id, status: 'sent', title: 'The chat froze' })
    expect(docs[0]).toMatchObject({
      status: 'new',
      client: 'mexerica-desktop/0.172.0',
      platform: 'macos',
      issue: { state: 'created', identifier: 'MEP-1' },
    })
    expect(docs[0]?.purgeAt).toBeUndefined()
    expect(issues).toEqual([id])
    expect((await post(`/mexerica-support/reports/${id}/send`)).status).toBe(409)
    expect(await (await root.request(`/mexerica-support/reports/${id}`)).json()).toMatchObject({
      status: 'sent',
    })
  })

  test('an issue that fails still keeps the ticket', async () => {
    const { post, propose, docs } = setup({
      createIssue: () => Promise.reject(new Error('down')),
    })
    const id = await propose()

    expect((await post(`/mexerica-support/reports/${id}/send`)).status).toBe(200)
    expect(docs[0]).toMatchObject({ status: 'new', issue: { state: 'failed' } })
  })

  test('a dismissed card sends nothing', async () => {
    const { post, propose, docs, issues } = setup()
    const id = await propose()

    expect((await post(`/mexerica-support/reports/${id}/dismiss`)).status).toBe(200)
    expect(docs[0]?.status).toBe('dismissed')
    expect((await post(`/mexerica-support/reports/${id}/send`)).status).toBe(409)
    expect(issues).toEqual([])
  })

  test('an expired card sends nothing', async () => {
    const { post, propose, clock, issues } = setup()
    const id = await propose()

    clock.at += 61 * MIN
    expect((await post(`/mexerica-support/reports/${id}/send`)).status).toBe(410)
    expect(issues).toEqual([])
  })

  test('an unknown platform or extra field is refused', async () => {
    const { post, propose } = setup()
    const id = await propose()

    expect((await post(`/mexerica-support/reports/${id}/send`, { platform: 'amiga' })).status).toBe(
      400,
    )
    expect((await post(`/mexerica-support/reports/${id}/send`, { file: 'x.sh' })).status).toBe(400)
  })

  test('an unknown client header is not kept', async () => {
    const { post, propose, docs } = setup()
    const id = await propose()

    await post(`/mexerica-support/reports/${id}/send`, {}, { 'X-Atlas-Client': '<script>' })
    expect(docs[0]?.client).toBeUndefined()
  })
})

describe('the person edits the card before sending', () => {
  const EDITS = {
    title: 'Chat froze after update',
    description: 'After the update, a message from ana.silva@example.com left the chat stuck.',
    steps: '1. Open the chat',
  }

  test('edited text is cleaned again before it is kept', async () => {
    const { post, propose, docs, root } = setup()
    const id = await propose()
    const response = await post(`/mexerica-support/reports/${id}/send`, EDITS)

    expect(response.status).toBe(200)
    expect(docs[0]?.title).toBe(EDITS.title)
    expect(docs[0]?.description).not.toContain('ana.silva@example.com')
    expect(docs[0]?.description).toMatch(/\[(•••|e-mail)\]/u)
    expect(docs[0]?.steps).toBe(EDITS.steps)
    expect(await response.json()).toMatchObject({ id, title: EDITS.title })
    expect(await (await root.request(`/mexerica-support/reports/${id}`)).json()).toMatchObject({
      title: EDITS.title,
      steps: EDITS.steps,
    })
  })

  test('edits out of the limits are refused and nothing is stored', async () => {
    const { post, propose, docs, store, clock } = setup()
    const id = await propose()

    for (const edits of [
      { title: 'abc', description: 'x'.repeat(30), steps: '' },
      { title: 'Valid title', description: 'short', steps: '' },
      { title: 'Valid title', description: 'x'.repeat(30), steps: 'x'.repeat(10_001) },
      { title: 'Valid title', description: 'x'.repeat(30), steps: 7 },
    ])
      expect((await post(`/mexerica-support/reports/${id}/send`, edits)).status).toBe(400)
    expect(docs[0]?.title).toBe('The chat froze')
    expect(docs[0]?.status).toBe('proposed')
    expect((await store.consumeQuota(ANA, new Date(clock.at))).ok).toBe(true)
  })

  test('empty steps removes steps', async () => {
    const { post, store, docs, clock, root } = setup()
    const id = (
      await store.create({ ...draft(), steps: '1. Old step' }, new Date(clock.at), 60 * MIN)
    )._id.toHexString()
    const response = await post(`/mexerica-support/reports/${id}/send`, { steps: '' })

    expect(response.status).toBe(200)
    expect(docs[0]?.steps).toBeUndefined()
    expect(await response.json()).not.toHaveProperty('steps')
    expect(await (await root.request(`/mexerica-support/reports/${id}`)).json()).not.toHaveProperty(
      'steps',
    )
  })

  test('a CLI token cannot send edited text', async () => {
    const { post, propose, docs } = setup({}, { cliToken: true })
    const id = await propose()

    expect((await post(`/mexerica-support/reports/${id}/send`, EDITS)).status).toBe(403)
    expect(docs[0]?.title).toBe('The chat froze')
  })

  test('dismiss ignores edits and sends nothing', async () => {
    const { post, propose, docs, issues } = setup()
    const id = await propose()

    expect((await post(`/mexerica-support/reports/${id}/dismiss`, EDITS)).status).toBe(200)
    expect(docs[0]?.status).toBe('dismissed')
    expect(docs[0]?.title).toBe('The chat froze')
    expect(issues).toEqual([])
  })
})

describe('who may send', () => {
  test.each([
    ['a CLI token', { cliToken: true }],
    ['an agent run', { agentRun: true }],
    ['a conversation token', { conversation: true }],
  ])('%s is refused', async (_, caller) => {
    const { post, propose, docs } = setup({}, caller)
    const id = await propose()

    expect((await post(`/mexerica-support/reports/${id}/send`)).status).toBe(403)
    expect(docs[0]?.status).toBe('proposed')
  })

  test('someone else’s card reads as missing', async () => {
    const { post, propose, root } = setup()
    const id = await propose('user-bia')

    expect((await post(`/mexerica-support/reports/${id}/send`)).status).toBe(404)
    expect((await root.request(`/mexerica-support/reports/${id}`)).status).toBe(404)
  })
})

describe('limits per person', () => {
  test('one report every 5 minutes', async () => {
    const { post, propose, clock } = setup()
    const first = await propose()
    const second = await propose()

    expect((await post(`/mexerica-support/reports/${first}/send`)).status).toBe(200)
    const refused = await post(`/mexerica-support/reports/${second}/send`)

    expect(refused.status).toBe(429)
    expect(refused.headers.get('Retry-After')).toBe('300')
    expect(await refused.json()).toMatchObject({ error: { code: 'support_report_too_soon' } })
    clock.at += 5 * MIN + 1000
    expect((await post(`/mexerica-support/reports/${second}/send`)).status).toBe(200)
  })

  test('five a day', async () => {
    const { post, propose, clock } = setup()

    for (let n = 0; n < 5; n += 1) {
      expect((await post(`/mexerica-support/reports/${await propose()}/send`)).status).toBe(200)
      clock.at += 6 * MIN
    }
    const refused = await post(`/mexerica-support/reports/${await propose()}/send`)

    expect(refused.status).toBe(429)
    expect(await refused.json()).toMatchObject({ error: { code: 'support_report_daily_limit' } })
    clock.at = T0 + 24 * 60 * MIN + 1000
    expect((await post(`/mexerica-support/reports/${await propose()}/send`)).status).toBe(200)
  })

  test('a refused send keeps the card open', async () => {
    const { post, propose, docs } = setup()

    await post(`/mexerica-support/reports/${await propose()}/send`)
    const id = await propose()

    expect((await post(`/mexerica-support/reports/${id}/send`)).status).toBe(429)
    expect(docs[1]?.status).toBe('proposed')
  })

  test('a report over 1 MB is refused before it takes from the allowance', async () => {
    const { post, store, clock, docs } = setup()
    const big = await store.create(
      { ...draft(), description: 'x'.repeat(1_000_001) },
      new Date(clock.at),
      60 * MIN,
    )

    expect((await post(`/mexerica-support/reports/${big._id.toHexString()}/send`)).status).toBe(413)
    expect(docs[0]?.status).toBe('proposed')
    expect((await store.consumeQuota(ANA, new Date(clock.at))).ok).toBe(true)
  })
})

describe('screenshots the person marked', () => {
  test('go with the send, cleaned, and the card and the issue count them', async () => {
    const { post, propose, docs, images, root } = setup()
    const id = await propose()
    const response = await post(`/mexerica-support/reports/${id}/send`, {
      images: [shot(1).toString('base64'), shot(2).toString('base64')],
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ images: 2, progress: { state: 'received' } })
    expect(docs[0]?.images).toBe(2)
    expect(images.get(id)?.map((image) => image.includes(Buffer.from('Exif')))).toEqual([
      false,
      false,
    ])
    expect(await (await root.request(`/mexerica-support/reports/${id}`)).json()).toMatchObject({
      images: 2,
    })
  })

  test('anything but a JPEG is refused and nothing is taken', async () => {
    const { post, propose, docs, images, clock, store } = setup()
    const id = await propose()

    for (const image of [
      Buffer.from('#!/bin/sh\nrm -rf /').toString('base64'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64'),
      'not base64',
    ])
      expect((await post(`/mexerica-support/reports/${id}/send`, { images: [image] })).status).toBe(
        400,
      )
    expect(docs[0]?.status).toBe('proposed')
    expect(images.size).toBe(0)
    expect((await store.consumeQuota(ANA, new Date(clock.at))).ok).toBe(true)
  })

  test('at most three, and 1 MB with the text', async () => {
    const { post, propose, docs, store, clock } = setup()
    const id = await propose()
    const small = shot().toString('base64')
    const heavy = (bytes: number) =>
      Buffer.from([
        0xff,
        0xd8,
        ...Array.from({ length: Math.ceil(bytes / 60_000) }, () =>
          segment(0xdb, Array<number>(60_000).fill(9)),
        ).flat(),
        ...SCAN,
      ]).toString('base64')

    expect(
      (await post(`/mexerica-support/reports/${id}/send`, { images: [small, small, small, small] }))
        .status,
    ).toBe(400)
    expect(
      (
        await post(`/mexerica-support/reports/${id}/send`, {
          images: Array(3).fill(heavy(340_000)),
        })
      ).status,
    ).toBe(413)
    expect(docs[0]?.status).toBe('proposed')
    expect((await store.consumeQuota(ANA, new Date(clock.at))).ok).toBe(true)
    clock.at += 6 * MIN
    expect(
      (
        await post(`/mexerica-support/reports/${id}/send`, {
          images: Array(3).fill(heavy(300_000)),
        })
      ).status,
    ).toBe(200)
  })
})

describe('the person follows a sent report', () => {
  test('received, in review, then fixed in a version', async () => {
    const { post, propose, store, root } = setup()
    const id = await propose()
    const read = async () =>
      (
        (await (await root.request(`/mexerica-support/reports/${id}`)).json()) as {
          progress?: unknown
        }
      ).progress

    expect(await read()).toBeUndefined()
    await post(`/mexerica-support/reports/${id}/send`)
    expect(await read()).toEqual({ state: 'received' })
    await store.setStatus(id, 'in_review', 'admin', new Date(T0))
    expect(await read()).toEqual({ state: 'in_review' })
    await store.setStatus(id, 'resolved', 'admin', new Date(T0), '0.173.0')
    expect(await read()).toEqual({ state: 'resolved', fixedIn: '0.173.0' })
  })
})

describe('a send cut short leaves no screenshot behind', () => {
  test('a send that fails after the screenshots were written drops them, and a new try works', async () => {
    const crash = { on: true }
    const { post, propose, docs, images, pending, clock, store } = setup()
    const decide = store.decide.bind(store)

    store.decide = (...args) =>
      crash.on ? Promise.reject(new Error('connection lost')) : decide(...args)
    const id = await propose()
    const shots = [shot(1).toString('base64')]

    expect((await post(`/mexerica-support/reports/${id}/send`, { images: shots })).status).toBe(500)
    expect(images.has(id)).toBe(false)
    expect(docs[0]?.status).toBe('proposed')
    crash.on = false
    clock.at += 6 * MIN
    expect((await post(`/mexerica-support/reports/${id}/send`, { images: shots })).status).toBe(200)
    expect(images.get(id)).toHaveLength(1)
    expect(pending.has(id)).toBe(false)
  })

  test('screenshots written but never confirmed stay pending and unread', async () => {
    const { propose, store, pending } = setup()
    const id = await propose()
    const report = (await store.get(id))!

    await store.saveImages(report, [shot(1)], new Date(T0))
    expect(pending.has(id)).toBe(true)
    expect(await store.image(id, 0)).toBeNull()
  })
})

describe('a card proposed before the server cleaned folders and keys', () => {
  const OLD = {
    title: 'Crash in /Users/maria.silva/Projects',
    description:
      'Failed to open C:\\Users\\Maria Silva\\app\\config.json with Authorization: Bearer abcdefgh12345678',
    steps: '1. Open /home/maria/notes.md\n2. Sync https://git.example/repo?session=s3cr3tv4lu3',
  }
  const LEAKS = ['maria', 'Maria Silva', 'abcdefgh12345678', 's3cr3tv4lu3']
  const leaked = (text: string) => LEAKS.filter((value) => text.includes(value))

  test('shows clean in the card and reaches the team clean', async () => {
    const sent: string[] = []
    const { post, store, clock, docs, root } = setup({
      createIssue: (report) => {
        const body = issueBody(report)

        sent.push(body.title, body.description)

        return Promise.resolve({
          state: 'created',
          identifier: 'MEP-1',
          url: 'https://x.example/1',
        })
      },
    })
    const id = (
      await store.create({ ...draft(), ...OLD }, new Date(clock.at), 60 * MIN)
    )._id.toHexString()

    const card = JSON.stringify(
      await (await root.request(`/mexerica-support/reports/${id}`)).json(),
    )

    expect(leaked(card)).toEqual([])
    expect((await post(`/mexerica-support/reports/${id}/send`)).status).toBe(200)
    expect(leaked(JSON.stringify(docs[0]))).toEqual([])
    expect(sent).toHaveLength(2)
    expect(leaked(sent.join('\n'))).toEqual([])
  })
})
