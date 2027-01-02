import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  InboxContext,
  PersonalInbox as Inbox,
  InboxReplyOutcome,
} from '../../../shared/mexerica/personal-inbox'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

dom.localStorage.setItem('nuphos.locale', 'en')

// Invented accounts and items.
const account: Inbox['accounts'][number] = {
  id: 'a1',
  source: 'asana',
  name: 'ana@example.com',
  person: 'Ana',
  workspace: 'Entregas',
  status: 'active',
  coverage: 'complete',
  checkedAt: new Date().toISOString(),
}
const row = (n: number): Inbox['items'][number] => ({
  key: `a1:${n}`,
  accountId: 'a1',
  source: 'asana',
  reasons: ['assigned'],
  title: `Task ${n}`,
  place: 'Compras',
  at: new Date().toISOString(),
  version: 1,
  url: `https://app.asana.com/0/1/${n}`,
  read: false,
})
const sources: Inbox['sources'] = [
  { source: 'slack', available: true, canReply: false },
  { source: 'asana', available: true, canReply: false },
]
let answer: Inbox | null = null
const marks: unknown[] = []
const follows: unknown[][] = []

type Sent = { operationId: string; key: string; text: string }
const sent: Sent[] = []
let target: Omit<NonNullable<InboxContext['reply']>, 'person'> | null = null
let respond: () => Promise<InboxReplyOutcome> = async () => ({ state: 'sent' })
let checked: InboxReplyOutcome = { state: 'unknown' }

Object.assign(dom, {
  api: {
    mexericaPersonalInboxList: async () => answer,
    mexericaPersonalInboxMark: async (_team: string, mark: unknown) => void marks.push(mark),
    mexericaPersonalInboxFollow: async (...args: unknown[]) => void follows.push(args),
    mexericaPersonalInboxFollowLink: async (...args: unknown[]) => {
      follows.push(args)

      return { error: 'personal_inbox_link_private' }
    },
    mexericaPersonalInboxAckGap: async (...args: unknown[]) => void follows.push(args),
    mexericaPersonalInboxContext: async (_team: string, _account: string, key: string) => ({
      entries: [],
      partial: false,
      ...(target && { reply: { ...target, person: `starter of ${key}` } }),
    }),
    mexericaPersonalInboxReply: async (_team: string, _account: string, request: Sent) => {
      sent.push(request)

      return respond()
    },
    mexericaPersonalInboxCheckReply: async (_team: string, operationId: string) => {
      follows.push(['check', operationId])

      return checked
    },
    mexericaPersonalInboxStart: async (...args: unknown[]) => void follows.push(args),
    mexericaPersonalInboxResolveReply: async (_team: string, _operation: string, was: boolean) => {
      follows.push(['resolve', was])

      return was ? { state: 'sent' } : { state: 'failed', reason: 'not_found' }
    },
    onPersonalInboxDeepLink: () => () => undefined,
  },
})

const { PersonalInbox } = await import('./PersonalInbox')
const { FollowLink } = await import('./FollowLink')
const { useInboxCard } = await import('./use-inbox-card')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function render(inbox: Inbox | null) {
  answer = inbox
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(PersonalInbox, { teamId: 'team' })))
  await settle()

  return {
    container,
    rows: () => [...container.querySelectorAll('[data-inbox-row]')] as unknown as HTMLElement[],
    close: () => act(() => root.unmount()),
  }
}

beforeEach(() => {
  queryClient.clear()
  dom.document.body.innerHTML = ''
  marks.length = 0
  follows.length = 0
  sent.length = 0
  target = null
  respond = async () => ({ state: 'sent' })
  checked = { state: 'unknown' }
  dom.localStorage.clear()
  dom.localStorage.setItem('nuphos.locale', 'en')
})

test('a server without these sources shows nothing', async () => {
  const view = await render(null)

  assert.equal(view.container.innerHTML, '')
  await view.close()
})

test('every action has a label and the arrows walk the rows', async () => {
  const view = await render({ sources, accounts: [account], items: [row(1), row(2)] })
  const labels = [...view.container.querySelectorAll('button[aria-label]')].map((button) =>
    button.getAttribute('aria-label'),
  )

  assert.ok(view.container.querySelector('section[aria-label="Slack and Asana"]'))
  for (const label of ['Mark Task 1 as read', 'Snooze Task 1', 'Dismiss Task 1'])
    assert.ok(labels.includes(label), label)
  const [first, second] = view.rows()

  assert.match(first!.textContent!, /Asana.*Unread.*Task 1.*Assigned to you.*Compras/)
  first!.focus()
  const down = new dom.KeyboardEvent('keydown', {
    key: 'ArrowDown',
    bubbles: true,
    cancelable: true,
  })

  await act(() => void first!.dispatchEvent(down as unknown as Event))
  assert.equal(down.defaultPrevented, true)
  assert.equal(dom.document.activeElement, second as unknown)
  await view.close()
})

test('opening a row shows its detail and marks it read', async () => {
  const view = await render({ sources: [], accounts: [account], items: [row(1)] })

  await act(() => view.rows()[0]!.click())
  await settle()
  assert.equal(view.rows()[0]!.getAttribute('aria-expanded'), 'true')
  assert.match(view.container.textContent!, /Open in Asana/)
  assert.deepEqual(marks, [{ accountId: 'a1', key: 'a1:1', version: 1, action: 'read' }])
  await view.close()
})

const mention = (n: number, following?: boolean): Inbox['items'][number] => ({
  ...row(n),
  source: 'slack',
  reasons: ['mention'],
  title: '#entregas',
  place: '',
  person: 'Marina',
  url: 'https://example.slack.com/archives/C1/p1',
  ...(following !== undefined && { following }),
})

test('keyboard: a Slack row follows and stops following with labelled buttons', async () => {
  const view = await render({
    sources: [],
    accounts: [{ ...account, source: 'slack' }],
    items: [mention(1, false), mention(2, true)],
  })
  const button = (label: string) =>
    view.container.querySelector(`button[aria-label="${label}"]`) as unknown as HTMLButtonElement
  const follow = button('Follow #entregas')

  assert.match(view.rows()[0]!.textContent!, /Slack.*#entregas.*Mentioned you.*Marina/)
  assert.equal(follow.tagName, 'BUTTON')
  assert.equal(follow.tabIndex, 0)
  follow.focus()
  assert.equal(dom.document.activeElement, follow as unknown)
  await act(() => follow.click())
  await act(() => button('Stop following #entregas').click())
  await settle()
  assert.deepEqual(follows, [
    ['team', 'a1', 'a1:1', true],
    ['team', 'a1', 'a1:2', false],
  ])
  await view.close()
})

test('pasting a link: the chosen account is sent and a refusal is said in words', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const accounts = [account, { ...account, id: 'a2', name: 'ana · Outra' }]

  await act(() => root.render(createElement(FollowLink, { teamId: 'team', accounts })))
  const input = container.querySelector('input') as unknown as HTMLInputElement
  const trigger = container.querySelector('[aria-label="Account"]') as unknown as HTMLElement
  const type = (element: HTMLElement, value: string, event: string) =>
    act(() => {
      const proto = Object.getPrototypeOf(element) as object

      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value)
      element.dispatchEvent(new dom.Event(event, { bubbles: true }) as unknown as Event)
    })

  await act(() => trigger.click())
  await settle()
  const option = [...dom.document.querySelectorAll('[role="option"]')].find((each) =>
    each.textContent!.includes('ana · Outra'),
  )

  await act(() => (option as unknown as HTMLElement).click())
  await settle()
  await type(input, 'https://t1.slack.com/archives/C1/p1798732800000100', 'input')
  await act(() =>
    (container.querySelector('button[type="submit"]') as unknown as HTMLButtonElement).click(),
  )
  await settle()
  assert.deepEqual(follows, [['team', 'a2', 'https://t1.slack.com/archives/C1/p1798732800000100']])
  assert.match(
    container.querySelector('[role="status"]')!.textContent!,
    /Private channels and direct messages cannot be followed/,
  )
  await act(() => root.unmount())
})

test('a gap says its interval, and is put away only once it was read', async () => {
  const gap = { from: '2026-05-04T09:00:00.000Z', to: '2026-05-04T10:30:00.000Z' }
  const lacking = { ...account, source: 'slack' as const, coverage: 'partial' as const }
  const view = await render({
    sources: [],
    accounts: [
      { ...lacking, gap: { ...gap, recovering: true, truncated: false } },
      { ...lacking, id: 'a2', gap: { ...gap, recovering: false, truncated: true } },
    ],
    items: [],
  })
  const [first, second] = view.container.querySelectorAll('[role="status"]')

  assert.match(first!.textContent!, /May 4.*May 4.*Looking for what was missed/)
  assert.equal(first!.querySelector('button'), null)
  assert.match(second!.textContent!, /may be missing.*Only part of that interval/)
  await act(() => (second!.querySelector('button') as unknown as HTMLButtonElement).click())
  await settle()
  assert.deepEqual(follows, [['team', 'a2', gap.to]])
  await view.close()
})

test('a server without follow offers no such button', async () => {
  const view = await render({ sources: [], accounts: [account], items: [mention(1)] })

  assert.equal(view.container.querySelector('button[aria-label^="Follow"]'), null)
  await view.close()
})

test('a partial or lost account says so in one line', async () => {
  const view = await render({
    sources: [],
    accounts: [
      { ...account, coverage: 'partial' },
      { ...account, id: 'a2', status: 'reconnect', coverage: 'unavailable' },
    ],
    items: [],
  })

  assert.equal(view.container.querySelectorAll('[role="status"]').length, 2)
  assert.match(view.container.textContent!, /may be missing items/)
  assert.match(view.container.textContent!, /needs to be connected again/)
  assert.doesNotMatch(view.container.textContent!, /caught up/)
  await view.close()
})

/** A Slack inbox with the first thread open, ready to be answered. */
async function answering(accountId = 'a1', threads = [mention(1)], allowed = true) {
  target = { as: 'ana · Padaria', place: '#entregas', shared: false, allowed }
  const view = await render({
    sources: [{ source: 'slack', available: true, canReply: true }],
    accounts: [{ ...account, id: accountId, source: 'slack' }],
    items: threads.map((item) => ({ ...item, accountId, key: `${accountId}:${item.key}` })),
  })
  const open = async (at: number) => {
    await act(() => view.rows()[at]!.click())
    await settle()
  }
  const field = () => view.container.querySelector('textarea') as unknown as HTMLTextAreaElement
  const button = (label: string) =>
    [...view.container.querySelectorAll('button')].find(
      (each) => each.textContent === label,
    ) as unknown as HTMLButtonElement | undefined
  const press = async (label: string) => {
    await act(() => button(label)!.click())
    await settle()
  }
  const type = (value: string) =>
    act(() => {
      const proto = Object.getPrototypeOf(field()) as object

      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field(), value)
      field().dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })

  await open(0)

  return { ...view, open, field, button, press, type }
}

const said = (view: { container: { textContent: string | null } }) => view.container.textContent!

test('reply: says who answers, where and in whose thread, and that a channel is shared', async () => {
  const view = await answering()

  assert.match(said(view), /Reply as ana · Padaria in #entregas, in the thread started by starter/)
  assert.doesNotMatch(said(view), /shared with another company/)
  await view.close()
  queryClient.clear()
  target = { ...target!, shared: true }
  const other = await render({ sources: [], accounts: [account], items: [mention(1)] })

  await act(() => other.rows()[0]!.click())
  await settle()
  assert.match(said(other), /This channel is shared with another company/)
  await other.close()
})

test('reply: reading only, one button asks for the permission of that account', async () => {
  const view = await answering('a1', [mention(1)], false)

  assert.equal(view.field(), null)
  await view.press('Allow replies')
  assert.deepEqual(follows, [['team', 'slack', { accountId: 'a1', write: true }]])
  await view.close()
})

test('account changes: the draft stays with the account it was written for', async () => {
  const first = await answering('a1')

  await first.type('for the first account')
  await first.close()
  queryClient.clear()
  dom.document.body.innerHTML = ''
  const second = await answering('a2')

  assert.equal(second.field().value, '')
  await second.close()
})

test('topic changes: the draft does not follow to another thread', async () => {
  const view = await answering('a1', [mention(1), mention(2)])

  await view.type('only for thread one')
  await view.open(1)
  assert.equal(view.field().value, '')
  await view.open(0)
  assert.equal(view.field().value, 'only for thread one')
  await view.close()
})

test('a failure keeps the text, and only a sent reply erases it', async () => {
  const view = await answering()

  respond = async () => ({ state: 'failed', reason: 'access' })
  await view.type('on my way')
  await view.press('Send')
  assert.equal(view.field().value, 'on my way')
  assert.match(said(view), /can no longer post/)
  respond = async () => ({ state: 'sent' })
  await view.press('Send')
  assert.equal(view.field().value, '')
  assert.notEqual(sent[0]!.operationId, sent[1]!.operationId)
  await view.close()
})

test('double click: one request while it is on its way', async () => {
  const view = await answering()
  const gate = Promise.withResolvers<InboxReplyOutcome>()

  respond = () => gate.promise
  await view.type('once')
  await act(() => {
    view.button('Send')!.click()
    view.button('Send')?.click()
  })
  await settle()
  assert.equal(sent.length, 1)
  assert.equal(view.field().readOnly, true)
  gate.resolve({ state: 'sent' })
  await settle()
  await view.close()
})

test('send returns late: no sending again until a check says what happened', async () => {
  const view = await answering()

  respond = async () => ({ error: 'no_answer' })
  await view.type('did it arrive?')
  await view.press('Send')
  assert.equal(view.button('Send'), undefined)
  assert.equal(view.field().readOnly, true)
  await view.press('Check if it was sent')
  assert.equal(view.button('Send'), undefined)
  // A record that is not there never reads as "not sent".
  checked = { error: 'personal_inbox_reply_missing' }
  await view.press('Check if it was sent')
  assert.equal(view.button('Send'), undefined)
  assert.match(said(view), /no record of this reply/)
  // An older server offers no way to say what was found.
  assert.equal(view.button('It is not there'), undefined)
  assert.deepEqual(follows[0], ['check', sent[0]!.operationId])
  await view.close()
})

test('comment: says as whom, on which task, that it completes nothing, and posts once', async () => {
  target = { as: 'ana@example.com', place: '', shared: false, allowed: true }
  respond = async () => ({ state: 'sent' })
  sent.length = 0
  const view = await render({ sources: [], accounts: [account], items: [row(1)] })

  await act(() => view.rows()[0]!.click())
  await settle()
  assert.match(said(view), /Comment as ana@example.com on Task 1, Compras/)
  assert.match(said(view), /Commenting does not complete the task/)
  assert.ok(view.container.querySelector('textarea[aria-label="Comment"]'))
  assert.doesNotMatch(said(view), /Slack|Reply/)
  await view.close()
})

test('comment: reading only, the button names comments and asks for that account', async () => {
  target = { as: 'ana@example.com', place: '', shared: false, allowed: false }
  follows.length = 0
  const view = await render({
    sources: [{ source: 'asana', available: true, canReply: true }],
    accounts: [account],
    items: [row(1)],
  })

  await act(() => view.rows()[0]!.click())
  await settle()
  assert.match(said(view), /Asana asks for one more permission/)
  assert.equal(view.container.querySelector('textarea'), null)
  const allow = [...view.container.querySelectorAll('button')].find(
    (each) => each.textContent === 'Allow comments',
  ) as unknown as HTMLButtonElement

  await act(() => allow.click())
  await settle()
  assert.deepEqual(follows, [['team', 'asana', { accountId: 'a1', write: true }]])
  await view.close()
})

for (const [choice, wasSent] of [
  ['It is there', true],
  ['It is not there', false],
] as const)
  test(`comment: still unsure after a check, "${choice}" settles it beside "Open in Asana"`, async () => {
    target = { as: 'ana@example.com', place: '', shared: false, allowed: true }
    respond = async () => ({ state: 'unknown' })
    checked = { state: 'unknown', canResolve: true }
    const view = await render({ sources: [], accounts: [account], items: [row(1)] })
    const button = (label: string) =>
      [...view.container.querySelectorAll('button')].find(
        (each) => each.textContent === label,
      ) as unknown as HTMLButtonElement | undefined
    const press = async (label: string) => {
      await act(() => button(label)!.click())
      await settle()
    }

    await act(() => view.rows()[0]!.click())
    await settle()
    const field = view.container.querySelector('textarea') as unknown as HTMLTextAreaElement

    await act(() => {
      const proto = Object.getPrototypeOf(field) as object

      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, 'on my way')
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    await press('Send')
    await press('Check if it was sent')
    assert.match(said(view), /Could not confirm that your comment arrived/)
    assert.ok(button('Open in Asana'))
    await press(choice)
    assert.deepEqual(follows.at(-1), ['resolve', wasSent])
    assert.equal(field.value, wasSent ? '' : 'on my way')
    await view.close()
  })

test('with one source the label and the failure name only it', async () => {
  const view = await render({
    sources: [{ ...sources[0]!, available: false }, sources[1]!],
    accounts: [account],
    items: [row(1)],
  })

  assert.ok(view.container.querySelector('section[aria-label="Asana"]'))
  assert.doesNotMatch(view.container.textContent!, /Slack/)
  await view.close()
})

const focused = () => (dom.document.activeElement as unknown as HTMLElement).textContent ?? ''
const control = (view: Awaited<ReturnType<typeof render>>, label: string) =>
  view.container.querySelector(`button[aria-label="${label}"]`) as unknown as HTMLElement

test('dismissing moves the focus to the next row, then the previous, then the title', async () => {
  const inbox = { sources, accounts: [account], items: [row(1), row(2), row(3)] }
  const view = await render(inbox)
  const dismiss = async (title: string, items: Inbox['items']) => {
    const button = control(view, `Dismiss ${title}`)

    button.focus()
    answer = { ...inbox, items }
    await act(() => button.click())
    await settle()
    await settle()
  }

  await dismiss('Task 2', [row(1), row(3)])
  assert.match(focused(), /Task 3/)
  await dismiss('Task 3', [row(1)])
  assert.match(focused(), /Task 1/)
  await dismiss('Task 1', [])
  assert.equal(focused(), 'Slack and Asana')
  await view.close()
})

test('snoozing moves the focus to the next row, then the title', async () => {
  const inbox = { sources, accounts: [account], items: [row(1), row(2)] }
  const view = await render(inbox)
  const snooze = async (title: string, items: Inbox['items']) => {
    const trigger = control(view, `Snooze ${title}`)

    trigger.focus()
    await act(() => trigger.click())
    await settle()
    answer = { ...inbox, items }
    const choice = dom.document.querySelector('[role="menuitem"]') as unknown as HTMLElement

    await act(() => choice.click())
    await settle()
    await settle()
  }

  await snooze('Task 1', [row(2)])
  assert.match(focused(), /Task 2/)
  await snooze('Task 2', [])
  assert.equal(focused(), 'Slack and Asana')
  await view.close()
})

test('opening an unread row reads its conversation once', async () => {
  let asked = 0
  const api = (dom as unknown as { api: Record<string, unknown> }).api
  const before = api.mexericaPersonalInboxContext

  api.mexericaPersonalInboxContext = async () => {
    asked++
    await new Promise((r) => setTimeout(r, 5))

    return { entries: [], partial: false }
  }
  const view = await render({ sources, accounts: [account], items: [row(1)] })

  await act(() => view.rows()[0]!.click())
  await settle()
  await settle()
  api.mexericaPersonalInboxContext = before
  await view.close()
  assert.equal(asked, 1)
})

const elsewhere = { operationId: 'operation-from-the-other-device', state: 'unknown' as const }

test('unconfirmed reply from another device: checking shows with no draft here', async () => {
  const view = await answering('a1', [{ ...mention(1), reply: elsewhere }])

  assert.equal(view.field().value, '')
  assert.equal(view.field().readOnly, true)
  assert.equal(view.button('Send'), undefined)
  checked = { state: 'failed', reason: 'not_found' }
  await view.press('Check if it was sent')
  assert.deepEqual(follows[0], ['check', elsewhere.operationId])
  await view.close()
})

test('a server without the open reply field: an empty draft just offers sending', async () => {
  const view = await answering()

  assert.equal(view.button('Check if it was sent'), undefined)
  assert.equal(view.field().readOnly, false)
  assert.ok(view.button('Send'))
  await view.close()
})

test('unfollowing a row that leaves the list keeps the focus in the section', async () => {
  const inbox: Inbox = {
    sources,
    accounts: [{ ...account, source: 'slack' }],
    items: [
      { ...row(1), source: 'slack', reasons: ['following'], following: true },
      { ...row(2), source: 'slack', following: false },
    ],
  }
  const view = await render(inbox)
  const button = control(view, 'Stop following Task 1')

  button.focus()
  answer = { ...inbox, items: [inbox.items[1]!] }
  await act(() => button.click())
  await settle()
  await settle()
  assert.equal(view.rows().length, 1)
  assert.equal(dom.document.activeElement, view.rows()[0] as unknown)
  await view.close()
})

test('a second read that fails keeps the open conversation and the field', async () => {
  const api = (dom as unknown as { api: Record<string, unknown> }).api
  const before = api.mexericaPersonalInboxContext
  const view = await answering()

  await view.type('half a sentence')
  api.mexericaPersonalInboxContext = async () => {
    throw new Error('429')
  }
  await act(() => control(view, 'Mark Task 1 as unread')?.click())
  await act(() => control(view, 'Mark Task 1 as read')?.click())
  await act(() => new Promise((resolve) => setTimeout(resolve, 8000)))
  api.mexericaPersonalInboxContext = before
  const field = view.field()

  await view.close()
  assert.equal(field.value, 'half a sentence')
}, 20_000)

test('after the repeat was sent, nothing says the reply was not sent', async () => {
  const view = await answering()

  respond = async () => ({ state: 'unknown' })
  await view.type('on my way')
  await view.press('Send')
  checked = { state: 'failed', reason: 'not_found' }
  await view.press('Check if it was sent')
  assert.match(said(view), /was not sent. You can send it again/)
  respond = async () => ({ state: 'sent' })
  await view.press('Send')
  assert.equal(sent.length, 2)
  assert.equal(view.field().value, '')
  assert.doesNotMatch(said(view), /was not sent/)
  await view.close()
})

test('a check the server could not make keeps the reply unconfirmed', async () => {
  const view = await answering()

  respond = async () => ({ error: 'no_answer' })
  await view.type('did it arrive?')
  await view.press('Send')
  checked = { error: 'personal_inbox_unavailable' }
  await view.press('Check if it was sent')
  assert.equal(view.button('Send'), undefined)
  await view.close()
})

for (const [choice, wasSent] of [
  ['It is there', true],
  ['It is not there', false],
] as const)
  test(`still unsure after a check: "${choice}" settles it`, async () => {
    const view = await answering()

    respond = async () => ({ state: 'unknown' })
    await view.type('on my way')
    await view.press('Send')
    assert.equal(view.button(choice), undefined)
    checked = { state: 'unknown', canResolve: true }
    await view.press('Check if it was sent')
    await view.press(choice)
    assert.deepEqual(follows.at(-1), ['resolve', wasSent])
    assert.equal(view.field().value, wasSent ? '' : 'on my way')
    assert.equal(view.button('It is there'), undefined)
    assert.equal(!!view.button('Send'), true)
    await view.close()
  })

test('a server that does not take replies is not told which account signs in again', async () => {
  const view = await render({
    sources: [{ source: 'slack', available: true, canReply: false }],
    accounts: [{ ...account, source: 'slack', status: 'reconnect', coverage: 'unavailable' }],
    items: [],
  })
  const button = [...view.container.querySelectorAll('button')].find(
    (each) => each.textContent === 'Sign in again',
  ) as unknown as HTMLButtonElement

  await act(() => button.click())
  await settle()
  assert.deepEqual(follows, [['team', 'slack', {}]])
  await view.close()
})

test('without the write permission, an unconfirmed comment can still be checked', async () => {
  target = { as: 'ana@example.com', place: '', shared: false, allowed: false }
  const view = await render({
    sources: [{ source: 'asana', available: true, canReply: true }],
    accounts: [account],
    items: [{ ...row(1), reply: elsewhere }],
  })

  await act(() => view.rows()[0]!.click())
  await settle()
  assert.match(said(view), /Check if it was sent/)
  assert.doesNotMatch(said(view), /Allow comments/)
  await view.close()
})

test('saying "It is not there" by keyboard keeps the focus in the reply', async () => {
  const view = await answering()

  respond = async () => ({ state: 'unknown' })
  await view.type('on my way')
  await view.press('Send')
  checked = { state: 'unknown', canResolve: true }
  await view.press('Check if it was sent')
  view.button('It is not there')!.focus()
  await view.press('It is not there')
  const kept = view.container.contains(dom.document.activeElement)

  await view.close()
  assert.equal(kept, true)
})

test('"Press Send again to send it" sends, even if the conversation could not be read again', async () => {
  const view = await answering()
  const api = (dom as unknown as { api: Record<string, unknown> }).api
  const before = api.mexericaPersonalInboxContext

  api.mexericaPersonalInboxContext = async () => {
    throw new Error('429')
  }
  respond = async () => ({ state: 'failed', reason: 'shared' })
  await view.type('on my way')
  await view.press('Send')
  await act(() => new Promise((resolve) => setTimeout(resolve, 8000)))
  assert.match(said(view), /Press Send again to send it/)
  await view.press('Send')
  await act(() => new Promise((resolve) => setTimeout(resolve, 8000)))
  api.mexericaPersonalInboxContext = before
  const flags = sent.map((each) => (each as Sent & { shared?: boolean }).shared)

  await view.close()
  assert.deepEqual(flags, [false, true])
})

test('a team that is not offered the Inbox has no card in Connectors and no section', async () => {
  const shown: number[] = []
  const Probe = () => {
    shown.push(useInboxCard('team', () => true).inCategory('messaging').length)

    return createElement(PersonalInbox, { teamId: 'team' })
  }
  const cards = async (inbox: Inbox) => {
    answer = inbox
    queryClient.clear()
    const container = dom.document.createElement('div')
    const root = createRoot(container as unknown as HTMLElement)

    await act(() => root.render(createElement(Probe)))
    await settle()
    const text = container.textContent

    await act(() => root.unmount())

    return [shown.at(-1), text]
  }
  const none = sources.map((source) => ({ ...source, available: false }))

  assert.deepEqual(await cards({ sources: none, accounts: [], items: [] }), [0, ''])
  assert.equal((await cards({ sources, accounts: [], items: [] }))[0], 1)
})
