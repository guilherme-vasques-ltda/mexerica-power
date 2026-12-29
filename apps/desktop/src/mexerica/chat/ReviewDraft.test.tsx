import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AppSelectOption } from '../../components/ui/select'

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
notifyManager.setScheduler(queueMicrotask)

const opened: string[] = []
const alerts: string[] = []
const reads: unknown[] = []
const row = (sessionId: string, id: string) => ({
  sessionId,
  title: id,
  faces: [{ id, name: id, agent: {} }],
  agentSessionIds: [id],
  kind: 'channel',
  owner: { id: 'me' },
  isOwner: true,
  teamId: 'team',
  readOnly: false,
  generalAccess: 'none',
})
const target = row('destination', 'Reviewer')
let detail: () => Promise<object> = async () => target

mock.module('../../api', () => ({
  api: {
    agentListConversations: async () => ({
      conversations: [
        row('source', 'Writer'),
        row('second-source', 'Writer'),
        { ...row('group', 'Team'), group: true },
        { ...row('shared', 'Shared'), generalAccess: 'view' },
        { ...row('archived', 'Old'), archivedAt: '2026-01-01' },
        target,
      ],
    }),
    agentGetConversation: async (...args: unknown[]) => {
      reads.push(args)

      return detail()
    },
  },
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (message: string) => alerts.push(message),
    apiError: (message: string) => alerts.push(message),
  },
}))
const { Button } = await import('../../components/ui/button')

mock.module('../../components/ui/select', () => ({
  AppSelect: ({
    options,
    onValueChange,
  }: {
    options: AppSelectOption[]
    onValueChange: (value: string) => void
  }) =>
    options.map((option) => (
      <Button key={option.value} onClick={() => onValueChange(option.value)}>
        {option.label}
      </Button>
    )),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { channelSeed, consumeChannelSeed } = await import('../../components/channels/channelSeed')
const { ReviewDraft } = await import('./ReviewDraft')

const { body } = dom.document
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

body.append(container)

const button = (label: string) =>
  [...body.querySelectorAll('button')].find(
    (item) => item.textContent === label || item.getAttribute('aria-label') === label,
  )
const click = (label: string) =>
  act(async () => {
    const found = button(label)

    assert.ok(found, `Missing ${label}`)
    found.click()
  })

async function chooseReviewer() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ReviewDraft teamId="team" sessionId="source" text="Draft" />))
  await click('Ask another Agent to review')
  for (const other of ['Writer', 'Team', 'Shared', 'Old']) assert.equal(button(other), undefined)
  await click('Reviewer')
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  consumeChannelSeed('destination')
  opened.length = 0
  alerts.length = 0
  reads.length = 0
  detail = async () => target
})

test('only the edited excerpt is appended to the same private chat after a fresh check', async () => {
  await chooseReviewer()
  const field = body.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, 'Edited\nquote')
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  assert.equal(channelSeed('destination'), null)
  await click('Open chat')
  assert.deepEqual(reads, [
    ['destination', 'team', { tail: 1, messages: 'omit', runtimeState: 'omit' }],
  ])
  assert.equal(opened.length, 1)
  const seed = channelSeed('destination')

  assert.ok(seed)
  assert.equal(seed.replace, false)
  assert.equal(Boolean(seed.autoSend), false)
  assert.equal(
    seed.text,
    'Review the excerpt below. Point out mistakes and explain what you would change.\n\n> Edited\n> quote',
  )
})

test('a chat that changed since the listing gets no draft and never opens', async () => {
  await chooseReviewer()
  for (const change of [
    { teamId: 'other' },
    { archivedAt: '2026-01-01' },
    { readOnly: true },
    { participantIds: ['another person'] },
    { generalAccess: 'reply' },
    { group: true },
    { owner: { id: 'other' } },
    row('destination', 'Replacement'),
  ]) {
    await click('Reviewer')
    detail = async () => ({ ...target, ...change })
    await click('Open chat')
    assert.equal(channelSeed('destination'), null)
    assert.equal(opened.length, 0)
  }
  assert.equal(alerts.length, 8)
})

test('cancelling while the server is checking the chat discards its reply', async () => {
  await chooseReviewer()
  const reply = Promise.withResolvers<object>()

  detail = () => reply.promise
  await click('Open chat')
  await click('Cancel')
  await act(async () => reply.resolve(target))
  assert.equal(channelSeed('destination'), null)
  assert.equal(opened.length, 0)
})
