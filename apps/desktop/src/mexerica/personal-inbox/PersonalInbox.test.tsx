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
  const view = await render({ sources: [], accounts: [account], items: [row(1), row(2)] })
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
  const select = container.querySelector('select') as unknown as HTMLSelectElement
  const type = (element: HTMLElement, value: string, event: string) =>
    act(() => {
      const proto = Object.getPrototypeOf(element) as object

      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value)
      element.dispatchEvent(new dom.Event(event, { bubbles: true }) as unknown as Event)
    })

  assert.equal(select.getAttribute('aria-label'), 'Account')
  await type(select, 'a2', 'change')
  await type(input, 'https://t1.slack.com/archives/C1/p1798732800000100', 'input')
  await act(() => (container.querySelector('button') as unknown as HTMLButtonElement).click())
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
