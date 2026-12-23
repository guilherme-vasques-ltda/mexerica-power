// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// How many external requests a connected Gmail pays for the E-mail page, with a pretend server and
// clock. The server's side of each count is in apps/backend/src/mexerica/mail/gmail.mongo.test.ts.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, jest, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { MailAccount, MailOp, MessageSummary } from '../../../shared/mexerica/mail-contract'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const PAGE = 25
const account = (id: string, provider = 'gmail'): MailAccount => ({
  id,
  provider,
  address: `${id}@example.com`,
  displayName: 'Ana',
  color: 'blue',
  status: 'connected',
})
const summary = (accountId: string, number: number): MessageSummary => ({
  id: `${accountId}-${String(number)}`,
  accountId,
  from: [{ name: 'Bo Lima', address: 'bo@example.com' }],
  to: [{ name: '', address: 'ana@example.com' }],
  subject: `Subject ${accountId} ${String(number)}`,
  date: new Date(Date.UTC(2026, 0, 1) - number * 60_000).toISOString(),
  read: true,
  starred: false,
  answered: false,
  hasAttachments: false,
})

let accounts: MailAccount[]
/** Requests to the mail provider, as the server makes them for each call of the app. */
let spent: Record<string, number>
let calls: { team: string; op: MailOp }[]

function answer(team: string, op: MailOp): unknown {
  calls.push({ team, op })
  const owner = 'accountId' in op ? accounts.find((item) => item.id === op.accountId) : undefined
  const pay = (count: number) => {
    if (owner) spent[owner.provider] = (spent[owner.provider] ?? 0) + count
  }

  switch (op.kind) {
    case 'state':
      return { mail: { version: 1, providers: ['imap', 'gmail'], features: [] }, active: true }
    case 'accounts':
      return { accounts }
    case 'folders':
      pay(2)

      return { folders: [{ path: 'INBOX', name: 'Inbox', role: 'inbox', unread: 0 }] }
    case 'messages': {
      pay(1 + PAGE)
      const from = Number(op.cursor ?? 0)

      return {
        messages: Array.from({ length: PAGE }, (_, at) => summary(op.accountId, from + at)),
        nextCursor: String(from + PAGE),
      }
    }
    case 'message':
      pay(1)

      return {
        message: {
          ...summary(op.accountId, 0),
          cc: [],
          replyTo: [],
          text: 'Body',
          html: null,
          blockedImages: 0,
          truncated: false,
          attachments: [],
        },
      }
    case 'drafts':
      return { drafts: [] }
    default:
      return undefined
  }
}

Object.assign(dom, {
  api: { mexericaMail: async (_user: string, team: string, op: MailOp) => answer(team, op) },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { MailPage } = await import('./MailPage')

const mounted: (() => Promise<void>)[] = []

beforeEach(() => {
  jest.useFakeTimers()
  queryClient.clear()
  // As the app's provider does: without it, coming back to the window reads nothing at all.
  queryClient.mount()
  accounts = [account('a')]
  spent = {}
  calls = []
})
afterEach(async () => {
  for (const close of mounted.splice(0)) await close()
  queryClient.unmount()
  jest.useRealTimers()
})

/** Lets time go by, with every answer that becomes due on the way. */
async function pass(ms: number) {
  const step = Math.max(10, Math.ceil(ms / 200))

  for (let gone = 0; gone < ms; gone += step)
    await act(async () => {
      jest.advanceTimersByTime(step)
      for (let turn = 0; turn < 20; turn++) await Promise.resolve()
    })
}

async function open(teamId = 'team') {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(createElement(MailPage, { teamId, userId: 'ana' })))
  await pass(500)
  const close = async () => {
    await act(async () => root.unmount())
    container.remove()
  }

  mounted.push(close)

  return async () => {
    mounted.splice(mounted.indexOf(close), 1)
    await close()
  }
}

async function click(label: string) {
  const found = [
    ...(dom.document.body.querySelectorAll('button') as unknown as Iterable<HTMLButtonElement>),
  ].find((item) => item.textContent === label || item.getAttribute('aria-label') === label)

  assert.ok(found, `no button "${label}" in: ${dom.document.body.textContent ?? ''}`)
  await act(async () => found.click())
  await pass(500)
}

async function refocus() {
  await pass(60_000)
  await act(async () => {
    dom.dispatchEvent(new dom.Event('focus'))
  })
  await pass(500)
}

/** What was spent since the last time this was asked. */
function paid(provider = 'gmail') {
  const total = spent[provider] ?? 0

  spent[provider] = 0

  return total
}

const FIRST_PAGE = 2 + 1 + PAGE

test('opening twice, resting and coming back to the window pay for one opening', async () => {
  const close = await open()

  assert.equal(paid(), FIRST_PAGE)
  await pass(20 * 60_000)
  assert.equal(paid(), 0)
  await refocus()
  assert.equal(paid(), 0)
  await close()
  await pass(10 * 60_000)
  await open()
  assert.equal(paid(), 0)
})

test('a list left for half an hour is read again when the page opens', async () => {
  const close = await open()

  paid()
  await close()
  await pass(31 * 60_000)
  await open()
  assert.equal(paid(), FIRST_PAGE)
})

test('two accounts and a second page are not read again on their own', async () => {
  accounts = [account('a'), account('b')]
  await open()

  assert.equal(paid(), 2 * FIRST_PAGE)
  await click('Load older messages')
  assert.equal(paid(), 2 * (1 + PAGE))
  await pass(10 * 60_000)
  await refocus()
  assert.equal(paid(), 0)
})

test('Refresh reads again every page on screen, once', async () => {
  await open()
  await click('Load older messages')
  paid()

  await click('Refresh')

  assert.equal(paid(), 2 + 2 * (1 + PAGE))
})

test('another team never answers from this team’s memory', async () => {
  const close = await open('team')

  paid()
  await close()
  calls = []
  await open('other')

  assert.equal(paid(), FIRST_PAGE)
  assert.ok(calls.every((call) => call.team === 'other'))
})

test('an IMAP account keeps refreshing on its own and on coming back', async () => {
  accounts = [account('a', 'imap')]
  await open()
  paid('imap')

  await pass(4 * 60_000 + 1000)
  assert.equal(paid('imap'), 2 * FIRST_PAGE)

  await refocus()
  assert.equal(paid('imap'), FIRST_PAGE)
})
