import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTrigger } from '../../api/agent-trigger-types'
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

mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (title: string) => shown.push(title),
    error: (title: string) => shown.push(title),
    apiError: (title: string) => shown.push(title),
  },
}))

const triggerId = 'b'.repeat(24)
const offer = { triggerId, kind: 'save_folder', target: '/Users/ana/Reports', basis: 'b' } as const
let state: object = {}
let refuse = false
let refusal = 409
const asked: HomeOperation[] = []

Object.assign(dom, {
  api: {
    mexericaHome: async (_team: string, op: HomeOperation) => {
      asked.push(op)
      if (op.kind === 'capabilities') return { ok: true, value: { automationPermissions: 1 } }
      if (op.kind !== 'automationPermissions' && refuse)
        return { ok: false, status: refusal, message: 'no' }
      if (op.kind === 'rehearseAutomation') return { ok: true, value: { sessionId: 's-1' } }

      return { ok: true, value: { state: 'ready', rehearsal: true, permissions: [], ...state } }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { RehearseButton } = await import('./RehearseButton')
const { AlwaysInAutomation } = await import('./AlwaysInAutomation')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))
let unmount: (() => void) | undefined

async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } })

  unmount = () => {
    root.unmount()
    client.clear()
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client }, element)))
  await settle()
}
const started: unknown[] = []
const rehearse = ({ unsaved = false, saves = true } = {}) =>
  mount(
    createElement(RehearseButton, {
      teamId: 'team',
      trigger: { id: triggerId, name: 'Sales' } as AgentTrigger,
      unsaved,
      onSave: () => {
        started.push('save')

        return Promise.resolve(saves)
      },
      onStarted: (sessionId) => started.push(sessionId),
    }),
  )
const buttons = (label: string, inside = '') =>
  [...dom.document.querySelectorAll(`${inside} button`)].filter(
    (each) => each.textContent === label,
  ) as unknown as HTMLElement[]
const press = async (label: string, inside?: string) => {
  await act(async () => buttons(label, inside)[0]?.click())
  await settle()
}
const presses = () =>
  asked.flatMap((op) => (op.kind === 'rehearseAutomation' ? [op.requestId] : []))
const DIALOG = '[role="alertdialog"]'

beforeEach(async () => {
  await act(async () => unmount?.())
  unmount = undefined
  dom.document.body.replaceChildren()
  shown.length = 0
  asked.length = 0
  started.length = 0
  state = {}
  refuse = false
  refusal = 409
})

test('it is offered only where the Bot asks and the server can do it', async () => {
  for (const each of [
    { rehearsal: undefined },
    { state: 'full_access' },
    { state: 'not_applied' },
  ]) {
    state = each
    await rehearse()
    assert.equal(buttons('Rehearse').length, 0)
    await act(async () => unmount?.())
    dom.document.body.replaceChildren()
  }
})

test('it says it is real, runs once on a double click and opens the conversation', async () => {
  await rehearse()
  await press('Rehearse')
  assert.deepEqual(presses(), [])
  assert.match(dom.document.querySelector(DIALOG)?.textContent ?? '', /not a simulation/)
  const confirm = buttons('Rehearse', DIALOG)[0]

  await act(async () => {
    confirm?.click()
    confirm?.click()
  })
  await settle()
  assert.equal(presses().length, 1)
  assert.deepEqual(started, ['s-1'])
  assert.deepEqual(shown, ['Rehearsal started'])
})

test('a refused start can be tried again as the same press', async () => {
  refuse = true
  await rehearse()
  await press('Rehearse')
  await press('Rehearse', DIALOG)
  assert.deepEqual(shown, ['Could not start the rehearsal'])
  assert.deepEqual(started, [])
  refuse = false
  if (!buttons('Rehearse', DIALOG).length) await press('Rehearse')
  await press('Rehearse', DIALOG)
  assert.equal(presses().length, 2)
  assert.equal(presses()[0], presses()[1])
})

test('changes are saved first, and nothing runs when they could not be', async () => {
  await rehearse({ unsaved: true, saves: false })
  await press('Save and rehearse')
  await press('Save and rehearse', DIALOG)
  assert.deepEqual(started, ['save'])
  assert.deepEqual(presses(), [])
})

test('Always allows only the folder it names, then answers the card', async () => {
  let answered = 0
  const card = () =>
    mount(
      createElement(AlwaysInAutomation, {
        teamId: 'team',
        offer,
        onAllowed: () => {
          answered += 1
        },
      }),
    )

  refuse = true
  await card()
  assert.match(
    dom.document.body.textContent,
    /Save files in a folder · \/Users\/ana\/Reports · Subfolders included/,
  )
  await press('Always in this automation')
  assert.equal(answered, 0, 'what was not allowed for good answers nothing')
  assert.deepEqual(shown, ['Could not allow it. Try again.'])
  refusal = 412
  await press('Always in this automation')
  assert.equal(answered, 0)
  assert.match(shown.at(-1) ?? '', /changed after the rehearsal started/)
  refuse = false
  await press('Always in this automation')
  assert.equal(answered, 1)
  assert.deepEqual(asked.at(-1), {
    kind: 'allowAutomationAction',
    triggerId,
    action: { kind: offer.kind, target: offer.target, basis: offer.basis },
    onThisComputer: false,
  })
})
