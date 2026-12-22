// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BergaOperation, BergaResponse } from '../contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'u1' }) }))

type Read = Extract<BergaOperation, { kind: 'history' }>

let reads: Read[] = []
const undone: string[] = []
let capabilities: Record<string, number> = {}
let answer: (op: Read) => BergaResponse

Object.assign(dom, {
  api: {
    mexericaBerga: (_team: string, op: BergaOperation): Promise<BergaResponse> => {
      if (op.kind === 'history') {
        reads.push(op)

        return Promise.resolve(answer(op))
      }
      if (op.kind === 'undoAction') {
        undone.push(op.id)

        return Promise.resolve({ ok: true, value: { state: 'undone' } })
      }

      return Promise.resolve({ ok: true, value: op.kind === 'capabilities' ? capabilities : {} })
    },
  },
})

const { HistoryEntryButton } = await import('./HistoryEntryButton')
const { HistoryBody } = await import('./HistoryWindow')
const { periodStart } = await import('./history-labels')
const { parseHistory } = await import('./parse-history')
const { bergaRequest } = await import('../request')
const { queryClient } = await import('../../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const line = (extra: Record<string, unknown>) => ({
  id: String(extra.title),
  at: new Date().toISOString(),
  kind: 'delegation',
  outcome: 'done',
  ...extra,
})
const page = (entries: unknown[], extra: Record<string, unknown> = {}): BergaResponse => ({
  ok: true,
  value: {
    entries,
    nextCursor: null,
    unavailable: [],
    bots: [{ botId: 'inbox', name: 'Inbox' }],
    retentionDays: { reply: 90, plugin: 7 },
    ...extra,
  },
})

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

beforeEach(() => {
  queryClient.clear()
  reads = []
  capabilities = {}
  answer = () => page([])
  dom.document.body.innerHTML = ''
})

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(element))
  await settle()
  const buttons = () =>
    [...dom.document.querySelectorAll('button')] as unknown as HTMLButtonElement[]
  const press = async (name: string) => {
    const node = buttons().find((button) => button.textContent?.trim() === name)

    assert.ok(node, `a "${name}" button`)
    await act(async () => node.click())
    await settle()
  }

  return {
    text: () => dom.document.body.textContent ?? '',
    buttons,
    press,
    unmount: () => act(() => root.unmount()),
  }
}

const opened: string[] = []
const body = () =>
  createElement(HistoryBody, {
    teamId: 't1',
    userId: 'u1',
    onOpenSession: (sessionId: string) => opened.push(sessionId),
  })

test('the button shows only where the server announces the history', async () => {
  const button = () =>
    createElement(HistoryEntryButton, { teamId: 't1', onOpenSession: () => undefined })

  capabilities = { berga: 1 }
  let view = await render(button())

  assert.equal(view.buttons().length, 0, 'an older server')
  await view.unmount()
  queryClient.clear()
  capabilities = { berga: 1, history: 1 }
  view = await render(button())
  assert.equal(reads.length, 0, 'nothing is read before it opens')
  await view.press('History')
  assert.equal(reads.length, 1)
  await view.unmount()
})

test('each line says what, who, the approval, where and how it ended', async () => {
  answer = () =>
    page([
      line({ title: 'Read invoices', botId: 'inbox', botName: 'Inbox', approval: 'chat' }),
      line({
        title: 'Fix checkout',
        kind: 'plugin',
        outcome: 'unconfirmed',
        service: 'Capy',
        project: 'shop',
        approval: 'rule',
        sessionId: 's1',
      }),
      line({ title: 'Send report', kind: 'reply', outcome: 'refused', detail: 'refused_busy' }),
      line({ title: 'Old request' }),
      line({ title: 'From the future', outcome: 'teleported' }),
    ])
  const view = await render(body())
  const rows = [...dom.document.querySelectorAll('li')].map((row) => row.textContent ?? '')

  assert.match(rows[0]!, /Read invoices.*Completed · Inbox · .*Started by Berga in the chat/u)
  assert.match(
    rows[1]!,
    /Fix checkout.*Not confirmed · Bot · Task sent to Capy · shop · Automatic, as you allowed/u,
  )
  assert.match(rows[2]!, /Send report.*Not carried out · Berga · .*Skipped: task busy/u)
  assert.doesNotMatch(rows[3]!, /Approved|Automatic|Started/u, 'no approval is made up')
  assert.match(rows[4]!, /Not confirmed/u)
  for (const row of [rows[1]!, rows[2]!, rows[4]!]) assert.doesNotMatch(row, /Completed/u)
  assert.match(view.text(), /90 days and outside services for 7 days/u)
  await view.press('Open conversation')
  assert.deepEqual(opened, ['s1'])
  await view.unmount()
})

test('a change says what it replaced and is undone from its line', async () => {
  const undoId = '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10'
  const change = {
    title: 'Ana Souza',
    kind: 'change',
    botId: 'berga',
    approval: 'rule',
    subject: 'person',
    changes: [{ field: 'contact', from: '1111', to: '2222' }],
  }

  answer = () => page([line({ ...change, undoId })])
  const view = await render(body())

  assert.match(view.text(), /Ana Souza.*Completed · Berga · People/u)
  assert.match(view.text(), /Contact: 1111 → 2222/u)
  answer = () => page([line({ ...change, outcome: 'undone' })])
  await view.press('Undo')
  assert.deepEqual(undone, [undoId])
  assert.match(view.text(), /Undone · Berga/u)
  assert.ok(!view.buttons().some((button) => button.textContent?.trim() === 'Undo'))
  await view.unmount()
})

test('says what could not load instead of looking empty', async () => {
  answer = () => page([], { unavailable: ['plugin'] })
  let view = await render(body())

  assert.match(view.text(), /could not load: Outside services/u)
  assert.doesNotMatch(view.text(), /Nothing was recorded/u)
  answer = () => page([])
  await view.press('Retry')
  assert.match(view.text(), /Nothing was recorded/u)
  await view.unmount()
  queryClient.clear()
  answer = () => ({ ok: false, status: 503, message: 'down' })
  view = await render(body())
  assert.match(view.text(), /Could not load the history/u)
  await view.unmount()
})

test('loads the next page with the server cursor', async () => {
  answer = (op) =>
    op.cursor
      ? page([line({ title: 'Second' })])
      : page([line({ title: 'First' })], { nextCursor: 'c1' })
  const view = await render(body())

  await view.press('Load more')
  assert.match(view.text(), /First[^]*Second/u)
  assert.equal(reads.at(-1)?.cursor, 'c1')
  assert.deepEqual(reads.at(-1)?.filter, reads[0]?.filter)
  await view.unmount()
})

test('main sends only the named filters', () => {
  const since = '2026-12-01T03:00:00.000Z'
  const send = (filter: unknown, cursor?: unknown) =>
    bergaRequest('t1', { kind: 'history', filter, cursor } as never)

  assert.deepEqual(send({ since }), {
    method: 'GET',
    path: `/teams/t1/berga/history?since=${encodeURIComponent(since)}`,
  })
  const { path } = send({ since, bot: 'inbox', kind: 'plugin', userId: 'x' }, `${since}_reply:1`)

  assert.match(path, /&bot=inbox&kind=plugin&cursor=/u)
  assert.doesNotMatch(path, /userId/u)
  for (const bad of [
    undefined,
    {},
    { since: 'x' },
    { since, bot: '../a' },
    { since, kind: 'audit' },
  ])
    assert.throws(() => send(bad))
  assert.throws(() => send({ since }, 'a b'))
})

test('a malformed answer is an error, and unknown lines are dropped', () => {
  assert.throws(() => parseHistory({}))
  assert.deepEqual(
    parseHistory({
      entries: [line({ title: 'x', kind: 'other' }), line({ title: 'y', at: 'z' }), 1],
    }).entries,
    [],
  )
})

test('a period starts at local midnight', () => {
  const now = new Date(2026, 11, 21, 15, 30)

  assert.equal(periodStart('today', now), new Date(2026, 11, 21).toISOString())
  assert.equal(periodStart('7', now), new Date(2026, 11, 15).toISOString())
})
