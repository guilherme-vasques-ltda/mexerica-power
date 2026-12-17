import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { createSupportTicketRoutes } from './routes'
import { memoryReportStore } from './test-doubles'

import type { SupportRouteDeps } from './routes'
import type { NewReport } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'

const ANA = 'user-ana'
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
  const { store, docs } = memoryReportStore()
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

  return { root, store, docs, clock, issues, propose, post }
}

describe('capabilities', () => {
  test('announced only where the server takes reports', async () => {
    expect(await (await setup().root.request('/mexerica-support/capabilities')).json()).toEqual({
      supportTickets: 1,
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
