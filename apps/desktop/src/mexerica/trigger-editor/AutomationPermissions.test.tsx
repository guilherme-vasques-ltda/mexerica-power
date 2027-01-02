import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { HomeOperation } from '../home/contract'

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

const shown: string[] = []
let here: { userId: string; deviceId: string } | null = null

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (title: string) => shown.push(title),
    apiError: (title: string) => shown.push(title),
  },
}))
mock.module('../../hooks/useThisComputer', () => ({ useThisComputer: () => here }))
mock.module('../../api', () => ({
  api: { selectLocalFolder: async () => ['/Users/ana/Picked'] },
}))

type Row = { id: string; kind: string; target: string; current: boolean }

const report: Row = {
  id: 'c'.repeat(24),
  kind: 'save_folder',
  target: '/Users/ana/R',
  current: true,
}
let rows: Row[] = []
let state = 'ready'
let leftOut: unknown[] = []
let announced = true
let refuse: { kind: string; status: number } | undefined
const asked: HomeOperation[] = []

Object.assign(dom, {
  api: {
    mexericaHome: async (_team: string, op: HomeOperation) => {
      asked.push(op)
      if (refuse?.kind === op.kind) return { ok: false, status: refuse.status, message: 'no' }
      if (op.kind === 'capabilities')
        return { ok: true, value: announced ? { automationPermissions: 1 } : {} }
      if (op.kind === 'allowAutomationAction')
        rows = [
          ...rows.filter((row) => row.target !== op.action.target),
          { ...op.action, id: 'd'.repeat(24), current: true },
        ]
      if (op.kind === 'removeAutomationPermission')
        rows = rows.filter((row) => row.id !== op.permissionId)

      return { ok: true, value: { state, runtimeId: 'local_u_d', permissions: rows, leftOut } }
    },
  },
})

const edited: unknown[][] = []

mock.module('../bot-settings/openBotEditor', () => ({
  openBotEditor: (...args: unknown[]) => edited.push(args.slice(0, 2)),
}))

const { createRoot } = await import('react-dom/client')
const { AutomationPermissions } = await import('./AutomationPermissions')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))
let unmount: (() => void) | undefined

async function mount(unsaved = false, botId?: string) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } })

  unmount = () => {
    root.unmount()
    client.clear()
  }
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(AutomationPermissions, {
          teamId: 'team',
          triggerId: 'b'.repeat(24),
          unsaved,
          botId,
        }),
      ),
    ),
  )
  await settle()
}
const text = () => dom.document.body.textContent
const button = (label: string) =>
  [...dom.document.querySelectorAll('button')].find(
    (each) => each.textContent === label || each.getAttribute('aria-label') === label,
  )
const click = async (label: string) => {
  await act(async () => button(label)?.click())
  await settle()
}
const input = () =>
  dom.document.querySelector<HTMLInputElement>('input[aria-describedby]' as never)!

async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
      input(),
      value,
    )
    input().dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}
const last = () => asked.at(-1)

beforeEach(async () => {
  await act(async () => unmount?.())
  unmount = undefined
  dom.document.body.replaceChildren()
  shown.length = 0
  asked.length = 0
  rows = []
  leftOut = []
  state = 'ready'
  announced = true
  refuse = undefined
  here = null
})

test('an older server shows nothing', async () => {
  announced = false
  await mount()
  assert.equal(text(), '')
  assert.equal(asked.length, 1)
})

test('allows one folder, with Enter too, and takes it back', async () => {
  await mount()
  assert.equal(button('Allow')?.disabled, true)
  await type(' /Users/ana/R ')
  await act(async () =>
    input().dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  )
  await settle()
  assert.deepEqual(last(), {
    kind: 'allowAutomationAction',
    triggerId: 'b'.repeat(24),
    action: { kind: 'save_folder', target: '/Users/ana/R' },
    onThisComputer: false,
  })
  assert.equal(input().value, '')
  assert.match(text(), /\/Users\/ana\/R/)
  await click('Stop allowing /Users/ana/R')
  assert.equal(last()?.kind, 'removeAutomationPermission')
  assert.equal(button('Stop allowing /Users/ana/R'), undefined)
})

test('a refused folder says what to do and keeps what was typed', async () => {
  refuse = { kind: 'allowAutomationAction', status: 400 }
  await mount()
  await type('/Users/ana')
  await click('Allow')
  assert.match(shown[0] ?? '', /full path of one folder/)
  assert.equal(input().value, '/Users/ana')
})

test('a removal that failed says it is still allowed', async () => {
  rows = [report]
  refuse = { kind: 'removeAutomationPermission', status: 500 }
  await mount()
  await click('Stop allowing /Users/ana/R')
  assert.deepEqual(shown, ['Could not remove it. It is still allowed.'])
  assert.ok(button('Stop allowing /Users/ana/R'))
})

test('what stopped counting says so and can be allowed again', async () => {
  rows = [{ ...report, current: false }]
  await mount()
  assert.match(text(), /Stopped:/)
  await click('Allow again')
  assert.equal(last()?.kind, 'allowAutomationAction')
  assert.doesNotMatch(text(), /Stopped:/)
})

test('a Bot these permissions do not hold for says so, and still lets them be removed', async () => {
  rows = [report]
  for (const [each, words] of [
    ['full_access', /has full access/],
    ['not_applied', /does not apply to it/],
    ['not_started', /first message/],
  ] as const) {
    state = each
    await mount()
    assert.match(text(), words)
    assert.equal(button('Allow'), undefined)
    assert.ok(button('Stop allowing /Users/ana/R'))
    await act(async () => unmount?.())
    dom.document.body.replaceChildren()
  }
})

test('nothing new is allowed over unsaved changes', async () => {
  await mount(true)
  await type('/Users/ana/R')
  assert.equal(button('Allow')?.disabled, true)
  assert.match(text(), /Save your changes before/)
})

test('choosing a folder is offered only on the computer of the Bot', async () => {
  await mount()
  assert.equal(button('Choose folder'), undefined)
  await act(async () => unmount?.())
  dom.document.body.replaceChildren()
  here = { userId: 'u', deviceId: 'd' }
  await mount()
  await click('Choose folder')
  assert.equal(input().value, '/Users/ana/Picked')
  assert.doesNotMatch(text(), /exactly as that computer/)
  await click('Allow')
  assert.equal((last() as { onThisComputer?: boolean }).onThisComputer, true)
})

test('a folder already shown is allowed as shown, never looked up again', async () => {
  here = { userId: 'u', deviceId: 'd' }
  rows = [{ ...report, current: false }]
  await mount()
  await click('Allow again')
  assert.deepEqual(last(), {
    kind: 'allowAutomationAction',
    triggerId: 'b'.repeat(24),
    action: { kind: 'save_folder', target: '/Users/ana/R' },
    onThisComputer: false,
  })
  await act(async () => unmount?.())
  dom.document.body.replaceChildren()
  rows = []
  leftOut = [
    {
      id: 'r1',
      at: '2026-12-22T11:00:00.000Z',
      steps: [{ kind: 'save_folder', target: '/Users/ana/Out', allowed: false }],
    },
  ]
  await mount()
  await act(async () =>
    [...dom.document.querySelectorAll('li button')]
      .find((each) => each.textContent === 'Allow')
      ?.dispatchEvent(new dom.Event('click', { bubbles: true })),
  )
  await settle()
  assert.deepEqual((last() as { action?: unknown }).action, {
    kind: 'save_folder',
    target: '/Users/ana/Out',
  })
  assert.equal((last() as { onThisComputer?: boolean }).onThisComputer, false)
})

test('a folder that is not on this computer says so and keeps what was typed', async () => {
  here = { userId: 'u', deviceId: 'd' }
  refuse = { kind: 'allowAutomationAction', status: 422 }
  await mount()
  await type('/Users/ana/Nope')
  await click('Allow')
  assert.deepEqual(shown, ['This folder was not found on this computer.'])
  assert.equal(input().value, '/Users/ana/Nope')
})

test('for another computer it says how to type the folder, and the truth about a site', async () => {
  await mount()
  assert.match(text(), /exactly as that computer shows it/)
})

test('a step left out is allowed from where it is shown, and what always needs you is not', async () => {
  const run = (allowed: boolean) => [
    {
      id: 'r1',
      at: '2026-12-22T11:00:00.000Z',
      steps: [
        { kind: 'open_site', target: 'example.com', unanswered: true, allowed },
        { kind: 'save_folder', allowed: false },
        { allowed: false },
      ],
    },
  ]
  const allowStep = () =>
    [...dom.document.querySelectorAll('li button')].filter((each) => each.textContent === 'Allow')

  leftOut = run(false)
  await mount(true)
  assert.equal((allowStep()[0] as unknown as HTMLButtonElement).disabled, true)
  await act(async () => unmount?.())
  dom.document.body.replaceChildren()
  await mount()
  assert.match(text(), /Steps not done: 3/)
  assert.match(text(), /Nobody answered in time/)
  assert.match(text(), /cannot be allowed here/)
  assert.match(text(), /always needs you/)
  assert.match(text(), /repeats the whole job/)
  assert.equal(allowStep().length, 1)
  leftOut = run(true)
  await act(async () => (allowStep()[0] as unknown as HTMLElement).click())
  await settle()
  assert.deepEqual((last() as { action?: unknown }).action, {
    kind: 'open_site',
    target: 'example.com',
  })
  assert.equal(allowStep().length, 0)
  assert.match(text(), /Allowed now/)
})

test('another channel says that Full Access lets it, with the way there', async () => {
  const at = '2026-12-20T12:00:00.000Z'

  // An AI that takes no permissions says it all the same.
  state = 'not_applied'
  leftOut = [
    {
      id: 'e'.repeat(24),
      at,
      steps: [{ otherChannel: 'post' }, { otherChannel: 'use' }, { otherChannel: 'new' }],
    },
  ]
  await mount(false, 'bot-1')
  assert.match(text(), /Post in another channel/)
  assert.match(text(), /Read or react in another channel/)
  assert.match(text(), /turn on “Full Access” for this/)
  // What this app does not know reads as any other step.
  assert.match(text(), /An action that always needs you/)
  await click('Change access')
  assert.deepEqual(edited, [['bot-1', 'connections']])
})

test('a command says that Full Access lets it, with the way there', async () => {
  edited.length = 0
  state = 'not_applied'
  leftOut = [
    {
      id: 'e'.repeat(24),
      at: '2026-12-20T12:00:00.000Z',
      steps: [{ ownWork: 'command' }],
    },
  ]
  await mount(false, 'bot-1')
  assert.match(text(), /Run a command/)
  assert.match(text(), /turn on “Full Access” for this/)
  await click('Change access')
  assert.deepEqual(edited.at(-1), ['bot-1', 'connections'])
})

test('another channel offers no way to access when it wakes no Agent', async () => {
  leftOut = [
    { id: 'e'.repeat(24), at: '2026-12-20T12:00:00.000Z', steps: [{ otherChannel: 'post' }] },
  ]
  await mount()
  assert.match(text(), /Post in another channel/)
  assert.equal(button('Change access'), undefined)
})
