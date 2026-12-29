import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { MailOp } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'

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
dom.document.documentElement.dir = 'rtl'
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const scope = { teamId: 'team', userId: 'me' }
const asks: MailOp[] = []
let items: FollowUpCard[] = []
let supported = false
let managed = false
const source = {
  id: 'b',
  accountId: 'a',
  from: [{ address: 'me@example.org', name: '' }],
  to: [{ address: 'ana@example.org', name: 'Ana' }],
  cc: [],
  subject: 'Proposta 42',
  html: null,
  text: 'Fictitious source.',
  blockedImages: 0,
}

Object.assign(dom, {
  api: {
    mexericaMail: async (user: string, team: string, op: MailOp) => {
      assert.equal(user, scope.userId)
      assert.equal(team, scope.teamId)
      asks.push(op)
      if (op.kind === 'state')
        return {
          active: true,
          mail: {
            version: 1,
            providers: ['gmail'],
            followUps: supported,
            managedFollowUps: managed,
          },
        }
      if (op.kind === 'message') return { message: source }
      assert.equal(op.kind, 'followUps')
      const body = op.body

      if (body.action === 'list') return { items }
      if (body.action === 'detail') return { ok: true, current: true, source, state: 'pending' }
      if (body.action === 'dismiss') items = items.filter((item) => item.version !== body.version)

      return { ok: true }
    },
  },
})
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { FollowUps } = await import('./FollowUps')
const date = '2030-01-20T17:00:00Z'
const held: FollowUpCard = {
  accountId: 'a',
  messageId: 'b',
  address: 'me@example.org',
  mode: 'approval',
  reference: '42',
  state: 'pending',
  dueAt: date,
  timeZone: 'UTC',
  nextAt: date,
  version: 'v1',
  peer: 'ana@example.org',
  excerpt: 'Review me',
}
const settle = async () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

async function mount(
  compact = false,
  sessionId?: string,
  offer?: import('../../../shared/mexerica/mail-follow-ups').FollowUpIntent,
) {
  queryClient.clear()
  asks.length = 0
  const node = document.createElement('div')

  document.body.append(node)
  const root = createRoot(node)

  await act(async () => root.render(createElement(FollowUps, { scope, compact, sessionId, offer })))
  await settle()
  await settle()

  return {
    node,
    close: async () => {
      await act(async () => root.unmount())
      node.remove()
      queryClient.clear()
    },
  }
}

test('an older server never receives a follow-up request', async () => {
  supported = false
  const view = await mount()

  try {
    assert.equal(view.node.innerHTML, '')
    assert.deepEqual(
      asks.map((op) => op.kind),
      ['state'],
    )
  } finally {
    await view.close()
  }
})

test('private RTL card offers an editable draft only for verified outstanding replies, then dismisses once', async () => {
  supported = true
  managed = true
  items = [
    held,
    {
      ...held,
      state: 'unavailable',
      version: 'v2',
      messageId: 'c',
      excerpt: undefined,
      peer: undefined,
    },
    {
      ...held,
      state: 'pending',
      mode: 'mine',
      version: 'v3',
      messageId: 'd',
      reference: undefined,
    },
  ]
  const view = await mount()

  try {
    const text = view.node.textContent

    assert.ok(text && !text.includes('Review me'))
    assert.ok(text.includes('Could not verify this conversation.'))
    assert.ok(text.includes('Your reply'))
    assert.equal(view.node.querySelectorAll('textarea').length, 0)
    const opener = Array.from(view.node.querySelectorAll('button')).find(
      (button) => button.textContent === 'Open',
    )

    assert.ok(opener)
    await act(async () => opener.click())
    await settle()
    assert.ok(document.querySelector('textarea')?.value.includes('#42'))
    assert.match(document.querySelector('[role=dialog]')?.textContent ?? '', /Fictitious source/)
    await act(async () =>
      document.querySelector<HTMLButtonElement>('[aria-label="Close"]')?.click(),
    )
    await settle()
    const dismiss = Array.from(view.node.querySelectorAll('button')).find(
      (button) => button.textContent === 'Dismiss',
    )

    assert.ok(dismiss)
    await act(async () => dismiss.click())
    await settle()
    assert.equal(view.node.querySelectorAll('textarea').length, 0)
    assert.equal(
      asks.filter((op) => op.kind === 'followUps' && op.body.action === 'dismiss').length,
      1,
    )
  } finally {
    await view.close()
  }
})

test('companion chat has one generic entry and hides future, private details', async () => {
  supported = true
  items = [held, { ...held, state: 'scheduled', version: 'next' }]
  const view = await mount(true)

  try {
    assert.equal(view.node.querySelectorAll('button').length, 1)
    assert.ok(view.node.textContent?.includes('(1 · Needs attention)'))
    assert.ok(!view.node.textContent?.includes('ana@example.org'))
    assert.ok(!view.node.textContent?.includes('Review me'))
  } finally {
    await view.close()
  }
})

test('a successful owner offer opens a form, and a local command never contacts the chat', async () => {
  const { followUpOffer, useFollowUpCommands } = await import('./follow-up-intent')
  const offer = followUpOffer({
    id: 'turn',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        state: 'output-available',
        toolCallId: 'offer',
        toolName: 'mcp__nuphos-tools__berga_email_follow_up',
        input: { action: 'prepare', mode: 'approval', reference: '42' },
        output: { structuredContent: { status: 'confirmation_required' } },
      },
    ],
  })

  assert.deepEqual(offer, { action: 'prepare', mode: 'approval', reference: '42' })
  supported = true

  let command: ReturnType<typeof useFollowUpCommands> | undefined

  function ComposerFixture() {
    command = useFollowUpCommands(scope, 'owner-chat')

    return createElement(FollowUps, { scope, compact: true, sessionId: 'owner-chat', offer })
  }
  const node = document.createElement('div')
  const root = createRoot(node)

  document.body.append(node)
  await act(async () => root.render(createElement(ComposerFixture)))
  await settle()
  try {
    assert.match(node.textContent ?? '', /Review email follow-up/)
    const submit = command!

    await act(async () => {
      assert.equal(submit('/compromissos next week', 0), false)
      assert.equal(submit('/compromissos', 1), false)
      assert.equal(submit('/compromissos', 0), true)
    })
    assert.match(document.querySelector('[role=dialog]')?.textContent ?? '', /Email commitments/)
    assert.equal(
      asks.some((op) => op.kind === 'followUps' && op.body.action === 'save'),
      false,
    )
  } finally {
    await act(async () => root.unmount())
    node.remove()
    queryClient.clear()
  }
})

test('a server with the earlier pilot can still open the list and source without new actions', async () => {
  supported = true
  managed = false
  items = [held]
  const view = await mount(false)

  try {
    const close = Array.from(view.node.querySelectorAll('button')).find(
      (button) => button.textContent === 'Open',
    )

    assert.ok(close)
    await act(async () => close.click())
    await settle()
    assert.match(document.querySelector('[role=dialog]')?.textContent ?? '', /Fictitious source/)
    assert.ok(asks.some((request) => request.kind === 'message'))
    assert.ok(
      !asks.some((request) => request.kind === 'followUps' && request.body.action === 'detail'),
    )
  } finally {
    await view.close()
  }
})
