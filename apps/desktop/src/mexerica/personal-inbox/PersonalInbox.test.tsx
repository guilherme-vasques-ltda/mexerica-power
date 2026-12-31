import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { PersonalInbox as Inbox } from '../../../shared/mexerica/personal-inbox'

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
    mexericaPersonalInboxContext: async () => ({ entries: [], partial: false }),
    onPersonalInboxDeepLink: () => () => undefined,
  },
})

const { PersonalInbox } = await import('./PersonalInbox')
const { FollowLink } = await import('./FollowLink')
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

test('a second read that fails keeps the open conversation', async () => {
  const api = (dom as unknown as { api: Record<string, unknown> }).api
  const before = api.mexericaPersonalInboxContext
  const at = new Date().toISOString()

  api.mexericaPersonalInboxContext = async () => ({
    entries: [{ id: '1', text: 'what was said', at }],
    partial: false,
  })
  const view = await render({ sources, accounts: [account], items: [row(1)] })

  await act(() => view.rows()[0]!.click())
  await settle()
  api.mexericaPersonalInboxContext = async () => {
    throw new Error('429')
  }
  await act(() => control(view, 'Mark Task 1 as unread')?.click())
  await act(() => control(view, 'Mark Task 1 as read')?.click())
  await act(() => new Promise((resolve) => setTimeout(resolve, 8000)))
  api.mexericaPersonalInboxContext = before
  const shown = view.container.textContent!

  await view.close()
  assert.match(shown, /what was said/)
  assert.match(shown, /Could not load the items/)
}, 20_000)
