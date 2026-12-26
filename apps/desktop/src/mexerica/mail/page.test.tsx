// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The page against a pretend server: turning on, connecting, reading, selecting and sending.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { buildAtlasError } from '../../../electron/atlas/error'

import type {
  Draft,
  MailAccount,
  MailFolder,
  MailOp,
  Message,
  MessageSummary,
  SignInInput,
  SignInReturn,
} from '../../../shared/mexerica/mail-contract'

const dom = new Window({ settings: { disableIframePageLoading: true } })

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

mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    value: string
    options: { value: string; label: unknown }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        onChange: (event: { target: { value: string } }) => props.onValueChange(event.target.value),
      },
      props.options.map((o) => createElement('option', { key: o.value, value: o.value }, o.value)),
    ),
}))

const account = (id: string, address: string): MailAccount => ({
  id,
  provider: 'imap',
  address,
  displayName: 'Ana',
  color: 'blue',
  status: 'connected',
})
const summary = (accountId: string, id: string, day: number): MessageSummary => ({
  id,
  accountId,
  from: [{ name: 'Bo Lima', address: 'bo@example.com' }],
  to: [{ name: '', address: 'ana@example.com' }],
  subject: `Subject ${id}`,
  date: `2026-01-0${String(day)}T12:00:00.000Z`,
  read: false,
  starred: false,
  answered: false,
  hasAttachments: false,
})

type Server = {
  present: boolean
  active: boolean
  accounts: MailAccount[]
  messages: Record<string, MessageSummary[]>
  drafts: Draft[]
  /** What the server offers; `gmail` lists the addresses not in E-mail yet. */
  gmail?: string[]
  features?: string[]
  folders?: MailFolder[]
  signIn?: string[]
  /** Why every read of a mailbox is refused. */
  refuse?: string
  /** Accounts that refuse every search. */
  noSearch?: string[]
}
let server: Server
let ops: MailOp[]
let signIns: SignInInput[]
const browserReturns = new Set<(result: SignInReturn) => void>()

const state = () => ({
  mail: {
    version: 1,
    providers: server.gmail ? ['imap', 'gmail'] : ['imap'],
    features: server.features,
    signIn: server.signIn,
  },
  active: server.active,
})
const message = (op: Extract<MailOp, { kind: 'message' }>): Message => ({
  ...(server.messages[op.accountId].find((item) => item.id === op.messageId) as MessageSummary),
  cc: [{ name: '', address: 'caio@example.com' }],
  replyTo: [],
  text: 'Plain body',
  html: '<p>Hello <img src="https://img.example.com/a.png"></p>',
  blockedImages: op.images ? 0 : 1,
  truncated: false,
  attachments: [],
})
let draft: Draft

function answer(op: MailOp): unknown {
  switch (op.kind) {
    case 'state':
      return server.present ? state() : null
    case 'activate':
      server.active = true

      return state()
    case 'deactivate':
      server.active = false

      return state()
    case 'accounts':
      return { accounts: server.accounts }
    case 'connect': {
      const added = account('new', op.body.address)

      server.accounts = [added]
      server.messages.new = []

      return { account: added }
    }
    case 'gmailChoices':
      return { addresses: server.gmail }
    case 'connectGmail': {
      const added = { ...account('g', op.body.address), provider: 'gmail' }

      server.accounts = [added]
      server.messages.g = []

      return { account: added }
    }
    case 'leaveSignIn':
      server.accounts = server.accounts.map(({ direct: _direct, ...item }) => item)

      return { account: server.accounts[0] }
    case 'folders':
      if (server.refuse) throw buildAtlasError('No', server.refuse)

      return {
        folders: server.folders ?? [{ path: 'INBOX', name: 'INBOX', role: 'inbox', unread: 0 }],
      }
    case 'messages':
      if (op.q && server.noSearch?.includes(op.accountId))
        throw buildAtlasError('No', 'mail_search_unsupported')

      return { messages: server.messages[op.accountId], nextCursor: null }
    case 'message':
      return { message: message(op) }
    case 'drafts':
      return { drafts: server.drafts }
    case 'reopen':
      server.drafts = server.drafts.map((item) => ({ ...item, state: 'draft', revision: 2 }))

      return { draft: server.drafts[0] }
    case 'createDraft':
    case 'forward':
      draft = {
        ...op.body,
        id: 'draft-1',
        isReply: op.kind === 'createDraft' && Boolean(op.body.replyTo),
        attachments:
          op.kind === 'forward'
            ? [{ id: 'f1', name: 'plan.pdf', type: 'application/pdf', bytes: 10 }]
            : [],
        state: 'draft',
        revision: 1,
        digest: 'a'.repeat(64),
        updatedAt: '2026-01-01T00:00:00.000Z',
      }

      return { draft, leftOut: op.kind === 'forward' ? ['large.zip'] : [] }
    case 'send':
      return { state: 'sent', rejected: [], savedToSent: true }
    default:
      return undefined
  }
}

Object.assign(dom, {
  api: {
    mexericaMailSignIn: async (_userId: string, _teamId: string, input: SignInInput) => {
      signIns.push(input)
    },
    onMailSignIn: (cb: (result: SignInReturn) => void) => {
      browserReturns.add(cb)

      return () => browserReturns.delete(cb)
    },
    mexericaMail: async (_userId: string, _teamId: string, op: MailOp) => {
      ops.push(op)

      return answer(op)
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { MailPage } = await import('./MailPage')

const mounted: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const close of mounted.splice(0)) await close()
})
beforeEach(() => {
  queryClient.clear()
  dom.localStorage.removeItem('mexerica.mail.compact-folders')
  ops = []
  signIns = []
  server = { present: true, active: true, accounts: [], messages: {}, drafts: [] }
})

const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))

async function until<T>(read: () => T | null | undefined | false): Promise<T> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const found = read()

    if (found) return found
    await tick()
  }
  throw new Error(`never appeared: ${dom.document.body.textContent ?? ''}`)
}

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(MailPage, { teamId: 'team', userId: 'ana' })))
  mounted.push(async () => {
    await act(() => root.unmount())
    container.remove()
  })
  await tick()

  return container as unknown as HTMLElement
}

const all = <T extends Element>(selector: string) => [
  ...(dom.document.body.querySelectorAll(selector) as unknown as Iterable<T>),
]
const button = (label: string) =>
  until(() =>
    all<HTMLButtonElement>('button').find(
      (item) => item.textContent === label || item.getAttribute('aria-label') === label,
    ),
  )
const checkbox = (label: string) =>
  until(() => all<HTMLElement>(`[role="checkbox"][aria-label="${label}"]`)[0])
const click = async (element: HTMLElement) => {
  await act(() => element.click())
  await tick()
}
const field = (label: string) =>
  until(() =>
    all<HTMLLabelElement>('label')
      .find((item) => item.textContent?.startsWith(label))
      ?.querySelector('input'),
  )

async function type(input: HTMLInputElement, value: string) {
  await act(() => {
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

    setter.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}
const text = () => dom.document.body.textContent ?? ''

test('turning E-mail on or off reads the plugin catalog again', async () => {
  const { catalogKey } = await import('../plugins/catalog-key')
  let reads = 0

  await queryClient.query({
    queryKey: catalogKey('team', 'ana'),
    queryFn: async () => ++reads,
    staleTime: 60_000,
  })
  server.active = false
  await render()
  await click(await button('Turn on Email'))
  await until(() => reads === 2)

  await click(await button('Turn off Email'))
  await until(() => all('button').filter((item) => item.textContent === 'Turn off Email')[1])
  await click(
    all<HTMLButtonElement>('button').findLast((item) => item.textContent === 'Turn off Email')!,
  )
  await until(() => reads === 3)
  assert.equal(server.active, false)
})

test('a server without E-mail says so, with nothing to press', async () => {
  server.present = false
  const page = await render()

  await until(() => ops.length > 0)
  await until(() => page.textContent === "This server doesn't have Email.")
  assert.equal(page.querySelector('button'), null)
})

test('turning on, then connecting an account without keeping its password', async () => {
  server.active = false
  await render()

  await click(await button('Turn on Email'))
  const password = await field('App password')

  await type(await field('Email address'), 'ana@icloud.example.com')
  await type(password, 'app-password')
  await click(await button('Connect account'))
  await until(() => text().includes('No messages here.'))

  const connect = ops.find((op) => op.kind === 'connect')

  assert.ok(connect?.kind === 'connect')
  assert.equal(connect.body.imap.host, 'imap.mail.me.com')
  assert.deepEqual(connect.body.smtp, {
    host: 'smtp.mail.me.com',
    port: 587,
    security: 'starttls',
  })
  const cached = queryClient
    .getQueryCache()
    .getAll()
    .map((query) => JSON.stringify([query.queryKey, query.state.data]))

  assert.equal(cached.join('').includes('app-password'), false)
  assert.equal(JSON.stringify({ ...dom.localStorage }).includes('app-password'), false)
})

test('a message opens sandboxed, and remote images load only after the person asks', async () => {
  server.accounts = [account('a', 'ana@example.com')]
  server.messages.a = [summary('a', 'm1', 1)]
  await render()

  await click(await until(() => all<HTMLElement>('li button:not([role])').at(-1)))
  const frame = await until(() => all<HTMLIFrameElement>('iframe')[0])

  assert.equal(frame.getAttribute('sandbox'), 'allow-popups')
  assert.equal(frame.getAttribute('name'), 'nuphos-file-preview')
  assert.match(frame.getAttribute('srcdoc') ?? '', /img-src data:;/u)
  assert.equal(ops.filter((op) => op.kind === 'act').length, 0)
  await click(await button('Show images'))
  await until(() => all('iframe')[0]?.getAttribute('srcdoc')?.includes('img-src data: https:'))
  assert.deepEqual(
    ops.flatMap((op) => (op.kind === 'message' ? [Boolean(op.images)] : [])),
    [false, true],
  )
})

test('all accounts are merged, and a selection is archived account by account', async () => {
  server.accounts = [account('a', 'ana@example.com'), account('b', 'ana@example.test')]
  server.messages.a = [summary('a', 'a3', 3), summary('a', 'a1', 1)]
  server.messages.b = [summary('b', 'b2', 2)]
  await render()

  await until(() => text().includes('Subject b2'))
  const order = [...text().matchAll(/Subject (\w\d)/gu)].map((match) => match[1])

  assert.deepEqual(order, ['a3', 'b2', 'a1'])
  await click(await checkbox('Select message: Subject a3'))
  await click(await checkbox('Select message: Subject b2'))
  await until(() => text().includes('2 selected'))
  await click(await button('Archive'))

  assert.deepEqual(
    ops.flatMap((op) => (op.kind === 'act' ? [[op.accountId, op.messageIds, op.action]] : [])),
    [
      ['a', ['a3'], 'archive'],
      ['b', ['b2'], 'archive'],
    ],
  )
})

test('a filter is written in the search, and an account that cannot do it is named', async () => {
  server.features = ['search']
  server.noSearch = ['b']
  server.accounts = [account('a', 'ana@example.com'), account('b', 'ana@example.test')]
  server.messages.a = [summary('a', 'a1', 1)]
  server.messages.b = [summary('b', 'b2', 2)]
  await render()

  await until(() => text().includes('Subject b2'))
  await click(await button('Search filters'))
  await click(
    await until(() =>
      all<HTMLElement>('[role="menuitem"]').find((item) => item.textContent === 'Last 7 days'),
    ),
  )
  await until(() => text().includes('This search does not work in: ana@example.test'))
  assert.equal(text().includes("Couldn't load"), false)
  assert.ok(text().includes('Subject a1'))
  assert.deepEqual(
    ops.flatMap((op) => (op.kind === 'messages' && op.q ? [op.q] : [])),
    ['newer_than:7d', 'newer_than:7d'],
  )
})

test('an older server offers no filters, and a refused search says why', async () => {
  server.noSearch = ['a']
  server.accounts = [account('a', 'ana@example.com')]
  server.messages.a = [summary('a', 'a1', 1)]
  await render()

  await until(() => text().includes('Subject a1'))
  assert.equal(all('[aria-label="Search filters"]').length, 0)
  await type(all<HTMLInputElement>('input[aria-label="Search email"]')[0], 'has:attachment')
  await until(() => text().includes('This account cannot do this search.'))
  assert.equal(
    all('button').some((item) => item.textContent === 'Try again'),
    false,
  )
})

test('a selection made as soon as the list opens stays', async () => {
  server.accounts = [account('a', 'ana@example.com')]
  server.messages.a = [summary('a', 'a1', 1)]
  await render()

  await click(await checkbox('Select message: Subject a1'))
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 500)))
  assert.ok(text().includes('1 selected'))
})

test('nothing is sent until Send, which carries the saved revision and digest', async () => {
  server.accounts = [account('a', 'ana@example.com')]
  server.messages.a = []
  await render()

  await click(await button('New email'))
  const send = await button('Send')

  assert.equal(send.disabled, true)
  await type(await field('To'), 'bo@example.com')
  assert.equal(
    ops.some((op) => op.kind === 'createDraft' || op.kind === 'send'),
    false,
  )
  await click(await button('Send'))
  await until(() => !text().includes('Discard draft'))

  assert.deepEqual(
    ops.flatMap((op) => (op.kind === 'createDraft' || op.kind === 'send' ? [op.kind] : [])),
    ['createDraft', 'send'],
  )
  assert.deepEqual(
    ops.find((op) => op.kind === 'send'),
    { kind: 'send', draftId: 'draft-1', revision: 1, digest: 'a'.repeat(64) },
  )
})

async function openMessage() {
  server.accounts = [account('a', 'ana@example.com')]
  server.messages.a = [summary('a', 'm1', 1)]
  await render()
  await click(await until(() => all<HTMLElement>('li button:not([role])').at(-1)))
}

test('Reply all writes to everyone else and still waits for Send', async () => {
  await openMessage()
  await click(await button('Reply all'))

  assert.equal((await field('To')).value, 'Bo Lima <bo@example.com>')
  assert.equal((await field('Cc')).value, 'caio@example.com')
  assert.equal((await field('Bcc')).value, '')
  assert.equal(
    ops.some((op) => op.kind === 'send'),
    false,
  )
})

test('Forward brings the files, says which stayed out, and still waits for Send', async () => {
  server.features = ['forward']
  await openMessage()
  await click(await button('Forward'))
  await until(() => text().includes('plan.pdf'))
  assert.ok(text().includes('were left out: large.zip'))
  const op = ops.find((item) => item.kind === 'forward')

  assert.equal(op?.kind === 'forward' && op.body.forward, 'm1')
  assert.equal((await button('Send')).disabled, true)
  await type(await field('To'), 'dani@example.com')
  assert.equal((await button('Send')).disabled, false)
  assert.equal(
    ops.some((item) => item.kind === 'send'),
    false,
  )
})

test('a server that cannot forward shows no button for it', async () => {
  await openMessage()
  await button('Reply all')
  assert.equal(
    all('button').some((item) => item.textContent === 'Forward'),
    false,
  )
})

test('Gmail connects with the connection already made, and asks for no password', async () => {
  server.gmail = ['ana@gmail.com']
  await render()

  await until(() => text().includes('No password is needed.'))
  assert.equal(all('input[type="password"]').length, 0)
  await click(await button('Connect account'))
  await until(() => text().includes('No messages here.'))
  assert.deepEqual(
    ops.find((op) => op.kind === 'connectGmail'),
    { kind: 'connectGmail', body: { address: 'ana@gmail.com', displayName: '' } },
  )
})

const allow = async (label: string) =>
  click(await until(() => all<HTMLElement>('label').find((item) => item.textContent === label)))
const come = async (result: SignInReturn) => {
  // Like the preload: each return is handed over once, to whoever listened first.
  await act(() => [...browserReturns][0]?.(result))
  await tick()
}

test('signing in to Gmail asks to read only, and more just when the person allows it', async () => {
  server.signIn = ['gmail']
  await render()

  await click(await button('Continue with Google'))
  await until(() => text().includes('Finish signing in in your browser'))
  assert.deepEqual(signIns, [{ provider: 'gmail', access: ['read'], displayName: '' }])
  assert.equal(all('input[type="password"]').length, 0)
  await allow('Send the emails you confirm')
  await click(await button('Continue with Google'))
  assert.deepEqual(signIns[1].access, ['read', 'send'])

  const added: MailAccount = {
    ...account('g', 'ana@gmail.com'),
    provider: 'gmail',
    direct: ['read'],
  }

  await come({ userId: 'ana', teamId: 'team', error: 'access_denied' })
  await button('Continue with Google')
  assert.equal(text().includes('Finish signing in in your browser'), false)
  server.accounts = [added]
  server.messages.g = []
  await come({ userId: 'ana', teamId: 'team', account: added })
  await until(() => text().includes('No messages here.'))
})

test('an account signed in to can allow more, sign in again or go back to Connectors', async () => {
  server.signIn = ['gmail']
  server.gmail = []
  server.accounts = [{ ...account('g', 'ana@gmail.com'), provider: 'gmail', direct: ['read'] }]
  server.messages.g = []
  await render()
  await click(await button('Accounts'))
  await click(await button('Allow more'))
  await allow('Mark, archive and move to the trash')
  await click(await button('Continue with Google'))
  assert.deepEqual(signIns, [
    { provider: 'gmail', access: ['read', 'organize'], displayName: '', accountId: 'g' },
  ])

  server.accounts = [{ ...server.accounts[0], direct: ['read', 'organize'] }]
  await come({ userId: 'ana', teamId: 'team', account: server.accounts[0] })
  await button('Allow more')
  assert.ok(text().includes('Email accounts'))
  assert.equal(
    all('button').some((item) => item.textContent === 'Continue with Google'),
    false,
  )

  server.accounts = [{ ...server.accounts[0], status: 'reconnect' }]
  await come({ userId: 'ana', teamId: 'team', error: 'mail_sign_in_expired' })
  await until(() => text().includes('This sign-in is no longer accepted.'))
  assert.equal(text().includes('Connect it again in Connectors.'), false)
  await click(await button('Use Connectors'))
  await until(() => text().includes('Use Connectors for ana@gmail.com?'))
  assert.equal(
    ops.some((op) => op.kind === 'leaveSignIn'),
    false,
  )
  await click(
    await until(() =>
      all<HTMLElement>('[role="alertdialog"] button').find(
        (item) => item.textContent === 'Use Connectors',
      ),
    ),
  )
  await until(() => text().includes('Connect it again in Connectors.'))
  assert.ok(ops.some((op) => op.kind === 'leaveSignIn' && op.accountId === 'g'))
})

test('a sign-in Google refuses while reading says so, and signing in again shows the mail', async () => {
  const direct: MailAccount = {
    ...account('g', 'ana@gmail.com'),
    provider: 'gmail',
    direct: ['read'],
  }

  server.signIn = ['gmail']
  server.gmail = []
  server.accounts = [direct]
  server.messages.g = []
  server.refuse = 'mail_sign_in_again'
  await render()
  await until(() => text().includes('This sign-in is no longer accepted.'))
  assert.equal(text().includes('Connectors'), false)
  // Its card says so at once, before the account list is read again.
  await click(await button('Accounts'))
  await until(() => text().includes('This sign-in is no longer accepted.'))
  await button('Continue with Google')
  await click(await button('Email'))
  server.refuse = undefined
  await come({ userId: 'ana', teamId: 'team', account: direct })
  await until(() => text().includes('No messages here.'))
})

test('a direct Gmail turned off for the person offers no sign-in until it is on', async () => {
  server.signIn = ['gmail']
  server.gmail = []
  server.accounts = [
    { ...account('g', 'ana@gmail.com'), provider: 'gmail', direct: ['read'], off: true },
  ]
  await render()
  await click(await button('Accounts'))
  await until(() => text().includes('Gmail is turned off for you in this team.'))
  assert.equal(
    all('button').some((item) => item.textContent === 'Allow more'),
    false,
  )
})

test('Outlook asks to read only, warns about an administrator, and says where its permission ends', async () => {
  server.signIn = ['outlook']
  await render()
  await until(() => text().includes('an administrator may have to approve Mexerica first'))
  await click(await button('Continue with Microsoft'))
  assert.deepEqual(signIns, [{ provider: 'outlook', access: ['read'], displayName: '' }])

  const added: MailAccount = {
    ...account('o', 'ana@outlook.com'),
    provider: 'outlook',
    status: 'reconnect',
    direct: ['read'],
  }

  server.accounts = [added]
  server.messages.o = []
  await come({ userId: 'ana', teamId: 'team', account: added })
  await click(await button('Accounts'))
  await until(() => text().includes('This sign-in is no longer accepted.'))
  await button('Continue with Microsoft')
  assert.equal(all('input[type="password"]').length, 0)
  assert.equal(
    all('button').some((item) => /password|Connectors/u.test(item.textContent ?? '')),
    false,
  )
  await click(await button('Remove account'))
  await until(() => text().includes('remove Mexerica from the apps in your Microsoft account'))
})

test('an Outlook refused or switched off while reading says so, and never points to Connectors', async () => {
  const direct: MailAccount = {
    ...account('o', 'ana@outlook.com'),
    provider: 'outlook',
    direct: ['read'],
  }

  server.signIn = ['outlook']
  server.accounts = [direct]
  server.messages.o = []
  server.refuse = 'mail_outlook_off'
  await render()
  await until(() => text().includes('Outlook is turned off here.'))
  server.refuse = 'mail_sign_in_again'
  await click(await button('Try again'))
  await until(() => text().includes('This sign-in is no longer accepted.'))
  assert.equal(text().includes('Connectors'), false)
  server.refuse = undefined
  await come({ userId: 'ana', teamId: 'team', account: direct })
  await until(() => text().includes('No messages here.'))
})

test('an older server offers no sign-in with Google', async () => {
  server.gmail = []
  server.accounts = [{ ...account('g', 'ana@gmail.com'), provider: 'gmail' }]
  server.messages.g = []
  await render()
  await click(await button('Accounts'))
  await button('Remove account')
  assert.equal(
    all('button').some((item) => /Google/u.test(item.textContent ?? '')),
    false,
  )
})

test('without a Gmail connection the form leads to Connectors and cannot be sent', async () => {
  server.gmail = []
  await render()

  await until(() => text().includes('Connect a Gmail account in Connectors first.'))
  await button('Open connectors')
  assert.equal((await button('Connect account')).disabled, true)
})

test('a Gmail turned off for the person says so on its account and leads to Connectors', async () => {
  server.accounts = [{ ...account('g', 'ana@example.com'), provider: 'gmail', off: true }]
  server.gmail = []
  await render()
  await click(await button('Accounts'))
  await until(() => text().includes('Gmail is turned off for you in this team.'))
  assert.ok(await button('Open connectors'))
  assert.equal(
    all<HTMLButtonElement>('button').some((item) => item.textContent === 'Change password'),
    false,
  )
})

test('a Gmail account to connect again leads to Connectors, never to a password', async () => {
  server.gmail = []
  server.accounts = [
    { ...account('g', 'ana@gmail.com'), provider: 'gmail', status: 'reconnect' as const },
  ]
  server.messages.g = []
  await render()

  await click(await button('Accounts'))
  await until(() => text().includes('Connect it again in Connectors.'))
  await button('Open connectors')
  assert.equal(all('input[type="password"]').length, 0)
  assert.equal(
    all('button').some((item) => item.textContent === 'Change password'),
    false,
  )
})

const kept = (state: Draft['state']): Draft => ({
  id: 'draft-9',
  accountId: 'a',
  to: [{ name: '', address: 'bo@example.com' }],
  cc: [],
  bcc: [],
  subject: 'Kept',
  text: 'Hi',
  isReply: false,
  attachments: [],
  state,
  revision: 1,
  digest: 'c'.repeat(64),
  updatedAt: '2026-01-01T00:00:00.000Z',
})

async function openKeptDraft(state: Draft['state']) {
  server.accounts = [account('a', 'ana@example.com')]
  server.messages.a = []
  server.drafts = [kept(state)]
  await render()
  await click(
    await until(() =>
      all<HTMLButtonElement>('button').find((b) => /Drafts/u.test(b.textContent ?? '')),
    ),
  )
  await click(
    await until(() => all<HTMLElement>('li button').find((b) => b.textContent?.includes('Kept'))),
  )
  await button('Discard draft')
}

test('a draft that may have gone out is only sent after Try again and another Send', async () => {
  await openKeptDraft('uncertain')

  await until(() => text().includes('This email may have been sent.'))
  assert.equal(
    all('button').some((item) => item.textContent === 'Send'),
    false,
  )
  await click(await button('Try again'))
  const send = await button('Send')

  assert.equal(ops.filter((op) => op.kind === 'send').length, 0)
  await click(send)
  assert.deepEqual(
    ops.flatMap((op) =>
      op.kind === 'reopen' || op.kind === 'send' ? [[op.kind, op.revision]] : [],
    ),
    [
      ['reopen', 1],
      ['send', 2],
    ],
  )
})

test('a draft that is being sent is locked', async () => {
  await openKeptDraft('sending')

  await until(() => text().includes('This email is being sent.'))
  assert.equal(
    all('button').some((item) => item.textContent === 'Send'),
    false,
  )
  assert.equal((await button('Discard draft')).disabled, true)
  assert.equal((await field('Subject')).readOnly, true)
  server.drafts = []
  await click(await button('Refresh'))
  await until(() => !text().includes('Discard draft'))
})

const label = (path: string, name: string, role: MailFolder['role'] = 'other'): MailFolder => ({
  path,
  name,
  role,
  unread: 0,
})

async function openGmail() {
  server.accounts = [{ ...account('g', 'ana@example.com'), provider: 'gmail' }]
  server.messages.g = []
  server.folders = [
    label('INBOX', 'Inbox', 'inbox'),
    label('SENT', 'Sent', 'sent'),
    label('SPAM', 'Spam', 'junk'),
    label('TRASH', 'Trash', 'trash'),
    label('Label_1', 'Projects/2026/Receipts'),
  ]
  await render()
  await button('Projects')
}

const listed = (name: string) =>
  all<HTMLButtonElement>('nav button').find((item) => item.textContent === name)

test('nested Gmail labels open branch by branch and are read by their own id', async () => {
  await openGmail()
  assert.equal(listed('2026'), undefined)

  await click(await button('Projects'))
  await click(await button('2026'))
  await click(await button('Receipts'))

  assert.equal(listed('Receipts')?.getAttribute('aria-current'), 'page')
  assert.ok(ops.some((op) => op.kind === 'messages' && op.folder === 'Label_1'))
  assert.equal(
    ops.some((op) => op.kind === 'act'),
    false,
  )
})

test('the arrow keys open and close a branch', async () => {
  await openGmail()
  const press = async (key: string) => {
    const parent = listed('Projects')!

    await act(async () => {
      parent.dispatchEvent(new dom.KeyboardEvent('keydown', { key, bubbles: true }) as never)
    })
  }

  await press('ArrowRight')
  assert.ok(listed('2026'))
  await press('ArrowLeft')
  assert.equal(listed('2026'), undefined)

  // Read from right to left, a branch opens to the left.
  dom.document.documentElement.style.direction = 'rtl'
  try {
    await press('ArrowRight')
    assert.equal(listed('2026'), undefined)
    await press('ArrowLeft')
    assert.ok(listed('2026'))
  } finally {
    dom.document.documentElement.style.direction = ''
  }
})

test('the short list keeps the folder being read and leads back to it', async () => {
  await openGmail()
  await click(await button('Projects'))
  await click(await button('2026'))
  await click(await button('Receipts'))
  const reads = () => ops.filter((op) => op.kind === 'messages').length
  const before = reads()

  await click(await button('Show fewer folders'))
  for (const name of ['Received', 'Sent', 'Spam']) assert.ok(listed(name), name)
  for (const name of ['Drafts', 'Trash', 'Projects']) assert.equal(listed(name), undefined, name)
  assert.equal(listed('Projects/2026/Receipts')?.getAttribute('aria-current'), 'page')
  assert.ok(listed('New email') && listed('Accounts') && listed('ana@example.com'))
  assert.equal(reads(), before)

  // It stays with its account, right after the folders of the short list.
  const names = all('nav button').map((item) => item.textContent)

  assert.equal(names[names.indexOf('Spam') + 1], 'Projects/2026/Receipts')

  await click(listed('Projects/2026/Receipts')!)
  assert.equal(listed('Receipts')?.getAttribute('aria-current'), 'page')
  assert.equal(dom.document.activeElement as unknown, listed('Receipts'))
  assert.equal(reads(), before)
})

test('leaving the short list shows the open folder even inside a branch closed by hand', async () => {
  await openGmail()
  await click(await button('Projects'))
  await click(await button('2026'))
  await click(await button('Receipts'))
  await click(listed('Projects')!)
  assert.equal(listed('Receipts'), undefined)

  await click(await button('Show fewer folders'))
  await click(listed('Projects/2026/Receipts')!)
  assert.equal(dom.document.activeElement as unknown, listed('Receipts'))
})

test('Drafts open in the short list keeps its own line, which leads back to the full one', async () => {
  await openGmail()
  await click(await button('Drafts'))
  await click(await button('Show fewer folders'))
  assert.equal(listed('Drafts')?.getAttribute('aria-current'), 'page')

  await click(listed('Drafts')!)
  await button('Show fewer folders')
  assert.equal(dom.document.activeElement as unknown, listed('Drafts'))
})

test('the choice of the short list is remembered', async () => {
  await openGmail()
  await click(await button('Show fewer folders'))
  for (const close of mounted.splice(0)) await close()

  await render()
  const toggle = await button('Show all folders')

  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
})

test('each new refusal has its own words', async () => {
  const { describeMailError } = await import('./errors')

  assert.deepEqual(
    ['mail_gmail_unreachable', 'mail_draft_space', 'mail_move_unsupported'].map(describeMailError),
    [
      'Gmail did not answer. Try again in a moment.',
      'The files in your drafts take up too much space. Delete some drafts or attachments and try again.',
      'Your email server cannot move only the selected messages, so nothing was changed.',
    ],
  )
})

test('the draft limit has its own words', async () => {
  const { describeMailError } = await import('./errors')

  assert.equal(
    describeMailError('mail_draft_limit'),
    'You have too many drafts. Delete some and try again.',
  )
})
