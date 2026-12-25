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
/** Holds the answer about the accounts, as a slow server does. */
let slowAccounts: Promise<void> | null
/** Holds the saving of a draft, so a request is on its way while something else happens. */
let slowDrafts: Promise<void> | null
let offline: boolean
/** How the next reads of an account end: a refusal's code, or `''` for a failure without one. */
let failing: Record<string, string>

function answer(team: string, op: MailOp): unknown {
  calls.push({ team, op })
  if (op.kind === 'accounts') return { accounts: accounts.map((item) => ({ ...item })) }
  const owner = 'accountId' in op ? accounts.find((item) => item.id === op.accountId) : undefined
  const pay = (count: number) => {
    if (owner) spent[owner.provider] = (spent[owner.provider] ?? 0) + count
  }

  const failure = 'accountId' in op ? failing[op.accountId] : undefined

  if (failure !== undefined)
    throw failure ? buildAtlasError('No', failure) : new Error('fetch failed')
  switch (op.kind) {
    case 'state':
      return { mail: { version: 1, providers: ['imap', 'gmail'], features: [] }, active: true }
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
    case 'createDraft':
    case 'updateDraft':
      return {
        draft: {
          ...op.body,
          id: 'draft-1',
          isReply: false,
          attachments: [],
          state: 'draft',
          revision: calls.length,
          digest: 'digest',
          updatedAt: new Date(0).toISOString(),
        },
      }
    default:
      return undefined
  }
}

Object.assign(dom, {
  api: {
    onMailSignIn: () => () => {},
    mexericaMail: async (_user: string, team: string, op: MailOp) => {
      if (op.kind === 'accounts') await slowAccounts
      if (op.kind === 'createDraft' || op.kind === 'updateDraft') await slowDrafts
      if (op.kind === 'accounts' && offline) throw new Error('offline')

      return answer(team, op)
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { buildAtlasError } = await import('../../../electron/atlas/error')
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
  slowAccounts = null
  slowDrafts = null
  offline = false
  failing = {}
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

const text = () => dom.document.body.textContent ?? ''

async function openFirstMessage() {
  const row = dom.document.body.querySelector('li button:not([role])')

  assert.ok(row, 'no message to open')
  await act(async () => (row as unknown as HTMLButtonElement).click())
  await pass(500)
  assert.ok(text().includes('Body'), 'the message did not open')
}

/** Every list and message text still in memory. */
const kept = () =>
  JSON.stringify(
    queryClient
      .getQueryCache()
      .findAll({ predicate: ({ queryKey }) => ['list', 'message'].includes(String(queryKey[4])) })
      .map((query) => [query.queryKey, query.state.data]),
  )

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

const unlink = (id: string) => {
  accounts = accounts.map((item) => (item.id === id ? { ...item, status: 'reconnect' } : item))
}

test('a Gmail unlinked while away shows nothing kept, at no cost in Gmail requests', async () => {
  const close = await open()

  await openFirstMessage()
  paid()
  await close()
  unlink('a')
  let release!: () => void

  slowAccounts = new Promise<void>((resolve) => {
    release = resolve
  })
  await open()
  // Before the server has answered, the list in memory is not drawn.
  assert.equal(text().includes('Subject a'), false)
  release()
  await pass(500)

  assert.equal(text().includes('Subject a'), false)
  assert.equal(text().includes('Body'), false)
  assert.equal(kept().includes('Subject a'), false)
  assert.equal(kept().includes('Body'), false)
  assert.ok(text().includes('Gmail'), text())
  assert.equal(paid(), 0)
})

test('nothing kept from Gmail shows when the server cannot say it is still linked', async () => {
  const close = await open()

  await close()
  paid()
  offline = true
  await open()
  await pass(5000)

  assert.equal(text().includes('Subject a'), false)
  assert.ok(text().includes('Try again'), text())
  assert.equal(paid(), 0)
})

test('a Gmail unlinked with the page open is cleared on coming back to the window', async () => {
  await open()
  await openFirstMessage()
  paid()
  unlink('a')

  await refocus()

  assert.equal(text().includes('Subject a'), false)
  assert.equal(text().includes('Body'), false)
  assert.equal(kept().includes('Subject a'), false)
  assert.equal(paid(), 0)
})

test('unlinking one account of the merged view removes only its messages', async () => {
  accounts = [account('a'), account('b')]
  await open()
  paid()
  unlink('a')

  await refocus()

  assert.equal(text().includes('Subject a'), false)
  assert.ok(text().includes('Subject b'))
  assert.equal(kept().includes('Subject a'), false)
  assert.equal(paid(), 1 + PAGE)
})

test('changing team drops the list and message of the one left', async () => {
  const close = await open('team')

  await openFirstMessage()
  await close()
  await open('other')

  assert.equal(kept().includes('"team","team"'), false)
  paid()
  await open('team')
  assert.equal(paid(), FIRST_PAGE)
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

const OFF = 'Gmail is turned off for you in this team.'
const REFUSED = 'Gmail no longer accepts this connection.'
const PASSING = 'Gmail did not answer. Try again in a moment.'

/** Nothing of account `a` is on screen or in memory. */
function assertNothingKept() {
  for (const part of ['Subject a', 'Body']) {
    assert.equal(text().includes(part), false, `${part} is on screen`)
    assert.equal(kept().includes(part), false, `${part} is in memory`)
  }
}

test('Gmail switched off with its connection kept is cleared and said, at no cost', async () => {
  const close = await open()

  await openFirstMessage()
  paid()
  accounts = [{ ...account('a'), off: true }]

  await refocus()

  assertNothingKept()
  assert.ok(text().includes(OFF), text())
  await close()
  await open()
  assertNothingKept()
  assert.ok(text().includes(OFF), text())
  assert.equal(paid(), 0)

  accounts = [account('a')]
  await click('Try again')
  assert.ok(text().includes('Subject a'))
  assert.equal(paid(), FIRST_PAGE)
})

test('a Google sign-in that ended says so, and not to use Connectors', async () => {
  accounts = [{ ...account('a'), direct: ['read'], status: 'reconnect' }]
  await open()

  assertNothingKept()
  assert.ok(text().includes('Google no longer accepts this sign-in. Sign in again.'), text())
  assert.equal(paid(), 0)
})

test('a refused access clears what was read and does not ask again on its own', async () => {
  await open()
  await openFirstMessage()
  paid()
  failing = { a: 'mail_gmail_reconnect' }

  await click('Refresh')

  assertNothingKept()
  assert.ok(text().includes(REFUSED), text())
  calls = []
  await pass(10 * 60_000)
  await refocus()
  // Nothing that reaches Gmail: no request names the account.
  assert.ok(
    calls.every((call) => !('accountId' in call.op)),
    JSON.stringify(calls),
  )

  failing = {}
  await click('Try again')
  assert.ok(text().includes('Subject a'))
  assert.ok(text().includes('Body'))
  // The list, and the message that was open.
  assert.equal(paid(), FIRST_PAGE + 1)
})

test('opening again after a refusal asks once, and shows nothing read before it', async () => {
  const close = await open()

  failing = { a: 'mail_gmail_reconnect' }
  await click('Refresh')
  await close()
  calls = []
  await open()

  assertNothingKept()
  assert.ok(text().includes(REFUSED), text())
  assert.equal(calls.filter((call) => call.op.kind === 'folders').length, 1)
})

test('a passing failure of Refresh keeps the list, says so and offers to try again', async () => {
  for (const failure of ['mail_gmail_unreachable', '']) {
    queryClient.clear()
    const close = await open()

    failing = { a: failure }
    await click('Refresh')
    // A failure without a code is tried once more before it is said.
    await pass(3000)

    assert.ok(text().includes('Subject a 0'), text())
    assert.ok(text().includes(failure ? PASSING : 'Something went wrong. Try again.'), text())
    assert.equal(text().includes(REFUSED), false)

    failing = {}
    await click('Try again')
    assert.equal(text().includes('Try again'), false, text())
    assert.ok(text().includes('Subject a 0'))
    await close()
  }
})

test('in the merged view a passing failure keeps that account, a refusal takes it away', async () => {
  accounts = [account('a'), account('b')]
  await open()
  failing = { a: 'mail_gmail_unreachable' }

  await click('Refresh')

  assert.ok(text().includes('Subject a 0'), text())
  assert.ok(text().includes('Subject b 0'))
  assert.ok(text().includes("Couldn't load: a@example.com"), text())

  failing = { a: 'mail_gmail_off' }
  await click('Refresh')

  assertNothingKept()
  assert.ok(text().includes('Subject b 0'), text())
  assert.ok(text().includes(`a@example.com: ${OFF}`), text())
})

const field = (name: string) =>
  dom.document.body.querySelector(`[name="${name}"], textarea[aria-label="${name}"]`) as unknown as
    HTMLInputElement | HTMLTextAreaElement | null

async function write(name: string, value: string) {
  const element = field(name)!
  const prototype = element.tagName === 'TEXTAREA' ? dom.HTMLTextAreaElement : dom.HTMLInputElement

  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype.prototype, 'value')!.set!.call(element, value)
    element.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}

const sendButton = () =>
  [
    ...(dom.document.body.querySelectorAll('button') as unknown as Iterable<HTMLButtonElement>),
  ].find((item) => item.textContent === 'Send')!

for (const [name, lose, why] of [
  ['unlinked', () => unlink('a'), REFUSED],
  [
    'switched off',
    () => {
      accounts = [{ ...account('a'), off: true }]
    },
    OFF,
  ],
  [
    'refused',
    () => {
      failing = { a: 'mail_gmail_reconnect' }
    },
    REFUSED,
  ],
] as const)
  test(`an email being written stays open when its account is ${name}, and is not sent`, async () => {
    await open()
    await click('Inbox')
    await click('New email')
    await write('to', 'bo@example.com')
    let release!: () => void

    slowDrafts = new Promise<void>((resolve) => {
      release = resolve
    })
    await write('Message', 'Half a thought')
    // Long enough for the save to leave; it has not answered yet.
    await pass(3000)
    await write('Message', 'Half a thought, then more')
    assert.equal(sendButton().disabled, false)
    lose()
    if (name === 'refused') await click('Refresh')
    else await refocus()

    assert.ok(field('Message'), `the editor closed: ${text()}`)
    assert.equal(field('Message')!.value, 'Half a thought, then more')
    assert.ok(text().includes(why), text())
    assert.equal(sendButton().disabled, true)
    assert.equal(text().includes('Subject a'), false)
    assert.ok(text().includes('a@example.com'))
    release()
    await pass(5000)

    assert.equal(field('Message')!.value, 'Half a thought, then more')
    const saved = calls.flatMap(({ op }) =>
      op.kind === 'createDraft' || op.kind === 'updateDraft' ? [op.body] : [],
    )

    assert.equal(saved.at(-1)?.text, 'Half a thought, then more')
    assert.ok(saved.every((body) => body.accountId === 'a'))
    assert.equal(
      calls.some(({ op }) => op.kind === 'send'),
      false,
    )
  })

test('with another account connected, the one lost is not swapped for it', async () => {
  accounts = [account('a'), account('b')]
  await open()
  await click('a@example.com')
  await click('Inbox')
  await click('New email')
  await write('to', 'bo@example.com')
  await write('Message', 'From a')
  await pass(3000)

  unlink('a')
  await refocus()

  assert.equal(field('Message')!.value, 'From a')
  assert.equal(sendButton().disabled, true)
  await write('Message', 'Still from a')
  await pass(3000)
  const saved = calls.flatMap(({ op }) =>
    op.kind === 'createDraft' || op.kind === 'updateDraft' ? [op.body] : [],
  )

  assert.equal(saved.at(-1)?.text, 'Still from a')
  assert.ok(saved.every((body) => body.accountId === 'a'))
})
