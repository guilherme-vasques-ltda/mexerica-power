import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  MethodProposal,
  MethodProposalCommand,
} from '../../../shared/mexerica/method-proposal'

// Run with: cd apps/desktop && bun test src/mexerica/method-proposal/MethodProposalDock.test.tsx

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

const team = 'a'.repeat(24)
const proposal: MethodProposal = {
  id: 'b'.repeat(64),
  revision: 1,
  origin: 'chat',
  title: 'Release notes',
  summary: 'When a version is about to ship.',
  rules: ['Read the merged pull requests.', '<b>Group</b> them by area.'],
}
const QUESTION = 'Keep this way of working?'
const refusal = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'server text', code })}`)

let served: { proposal: MethodProposal | null } | null
let reply: () => Promise<unknown>
let calls: { teamId: string; cmd: MethodProposalCommand }[] = []

Object.assign(dom, {
  api: {
    methodProposals: async (teamId: string, cmd: MethodProposalCommand) => {
      calls.push({ teamId, cmd })

      return cmd.kind === 'open' ? served : reply()
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { MethodProposalDock } = await import('./MethodProposalDock')
const body = dom.document.body
const host = body.appendChild(dom.document.createElement('div'))
const client = new QueryClient()
let root: ReturnType<typeof createRoot>

const user = { id: 'owner', name: 'owner', username: 'owner', email: '' }

const render = (props: { sessionId?: string; enabled?: boolean; active?: boolean } = {}) =>
  act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <CurrentUserContext value={user}>
          <MethodProposalDock teamId={team} sessionId="chat" enabled active={false} {...props} />
        </CurrentUserContext>
      </QueryClientProvider>,
    ),
  )

function button(label: string) {
  const target = [...host.querySelectorAll('button')].find(
    (item) => item.textContent === label || item.getAttribute('aria-label') === label,
  )

  if (!target) throw new Error(`Missing ${label} in ${host.textContent}`)

  return target
}

const click = (label: string) => act(async () => button(label).click())
const reads = () => calls.filter(({ cmd }) => cmd.kind === 'open').length
const answers = () => calls.map(({ cmd }) => cmd).filter((cmd) => cmd.kind === 'answer')

beforeEach(() => {
  served = { proposal }
  reply = async () => ({ state: 'applied' })
  calls = []
  root = createRoot(host as unknown as HTMLElement)
})

afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
})

test('shows the rules as plain text and remembers exactly the revision on screen', async () => {
  await render()
  expect(host.textContent).toContain(QUESTION)
  expect(host.textContent).toContain('Release notes')
  expect(host.textContent).toContain('<b>Group</b> them by area.')
  expect(host.querySelector('b')).toBeNull()
  await click('Remember')
  expect(calls.at(-1)).toEqual({
    teamId: team,
    cmd: { kind: 'answer', id: proposal.id, revision: 1, accept: true },
  })
  expect(host.textContent).toContain('Remembered')
  expect(host.textContent).toContain('three confirmations and your approval')
  expect(host.textContent).not.toContain(QUESTION)
  await click('Close')
  expect(host.textContent).toBe('')
})

test('the rules are open, and a rule added later opens them again with a warning', async () => {
  const warning = 'The Agent changed this suggestion. Check the rules before you answer.'
  const details = () => host.querySelector('details')

  served = { proposal }
  await render({ active: true })
  expect(details()?.open).toBe(true)
  expect(host.textContent).not.toContain(warning)
  await act(async () => {
    details()!.open = false
  })
  served = { proposal: { ...proposal, revision: 2, rules: [...proposal.rules, 'Add a date.'] } }
  await render({ active: false })
  expect(details()?.open).toBe(true)
  expect(host.textContent).toContain('Add a date.')
  expect(host.textContent).toContain(warning)
  expect(body.querySelector('[role=status][aria-live=polite]')?.textContent).toBe(warning)
})

test('No takes the line away without keeping anything', async () => {
  reply = async () => ({ state: 'dismissed' })
  await render()
  await click('No')
  expect(answers()).toEqual([{ kind: 'answer', id: proposal.id, revision: 1, accept: false }])
  expect(host.textContent).toBe('')
})

test('one click sends one answer while the server is thinking', async () => {
  let finish = (_value: unknown) => {}

  reply = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  await render()
  await click('Remember')
  expect(button('Remembering…').disabled).toBe(true)
  expect(button('No').disabled).toBe(true)
  await click('Remembering…')
  expect(answers()).toHaveLength(1)
  await act(async () => finish({ state: 'applied' }))
  expect(host.textContent).toContain('Remembered')
})

test('a failed request says so and the same answer can be sent again', async () => {
  reply = async () => {
    throw new Error('offline')
  }
  await render()
  await click('Remember')
  expect(host.querySelector('[role=alert]')?.textContent).toBe(
    'Could not confirm that it was remembered.',
  )
  expect(host.textContent).not.toContain('offline')
  reply = async () => ({ state: 'applied' })
  await click('Try again')
  const [first, second] = answers()

  expect(second).toEqual(first!)
  expect(host.textContent).toContain('Remembered')
})

test('a proposal that changed is read again and asked again, never accepted unseen', async () => {
  await render()
  reply = async () => {
    throw refusal('conflict')
  }
  served = { proposal: { ...proposal, revision: 2, rules: [...proposal.rules, 'Add a date.'] } }
  await click('Remember')
  expect(host.textContent).toContain(QUESTION)
  expect(host.textContent).toContain('Add a date.')
  expect(host.textContent).not.toContain('Remembered')
  expect(answers()).toHaveLength(1)
})

test('an older server hides the line and is not asked again when an answer ends', async () => {
  served = null
  await render({ active: true })
  expect(host.textContent).toBe('')
  expect(reads()).toBe(1)
  await render({ active: false })
  expect(reads()).toBe(1)
})

test('the end of an answer looks once more', async () => {
  served = { proposal: null }
  await render({ active: true })
  expect(host.textContent).toBe('')
  served = { proposal }
  await render({ active: false })
  expect(reads()).toBe(2)
  expect(host.textContent).toContain(QUESTION)
})

test('a conversation that is not the person’s asks nothing, and another one starts clean', async () => {
  await render({ enabled: false })
  expect(calls).toEqual([])
  await render()
  await click('Remember')
  expect(host.textContent).toContain('Remembered')
  served = { proposal: null }
  await render({ sessionId: 'other' })
  expect(host.textContent).toBe('')
})
