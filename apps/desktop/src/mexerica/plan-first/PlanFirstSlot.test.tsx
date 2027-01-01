import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { PlanDecisionResult, PlanFirst } from '../../../shared/mexerica/plan-first'

// Run with: cd apps/desktop && bun test src/mexerica/plan-first/PlanFirstSlot.test.tsx

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })

let plan: PlanFirst | null = null
let result: PlanDecisionResult = 'done'
const decided: unknown[][] = []
const sent: string[] = []
const asked: unknown[][] = []
let copies: unknown[] = []

Object.assign(dom, {
  api: {
    mexericaPlanFirst: () => Promise.resolve(plan),
    mexericaDecidePlanFirst: (...args: unknown[]) => {
      decided.push(args)

      return Promise.resolve(result)
    },
    projectWorkspace: (channel: string, _teamId: string, input: unknown) => {
      asked.push([channel, input])

      return Promise.resolve(channel === 'project-workspaces:list' ? copies : true)
    },
    onAuthChanged: () => () => {},
  },
})

const { createRoot } = await import('react-dom/client')
const { PlanFirstSlot } = await import('./PlanFirstSlot')
const { refreshWorktrees } = await import('../project-workspaces/projectWorkspaceClient')

const settle = async () => {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 20))
  })
}

async function show(next: PlanFirst | null, streaming = false) {
  plan = next
  result = 'done'
  decided.length = 0
  sent.length = 0
  asked.length = 0
  const host = dom.document.createElement('div')

  dom.document.body.replaceChildren(host)
  const root = createRoot(host as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(PlanFirstSlot, {
          sessionId: 's1',
          teamId: 't1',
          streaming,
          onSend: (text: string) => sent.push(text),
        }),
      ),
    )
  })
  await settle()
  const press = async (label: string) => {
    const button = [...host.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === label,
    )

    if (!button) throw new Error(`No button ${label} in ${host.textContent}`)
    await act(async () => {
      button.click()
    })
    await settle()
  }

  return { host, press, text: () => host.textContent ?? '' }
}

test('nothing shows without a plan, nor after its approval', async () => {
  expect((await show(null)).text()).toBe('')
  expect((await show({ stage: 'approved', version: 1 })).text()).toBe('')
})

test('while the plan is made, it says that nothing changes, with no button', async () => {
  const { host, text } = await show({ stage: 'planning', version: 1 }, true)

  expect(text()).toContain('Nothing changes until you approve')
  expect(host.querySelectorAll('button')).toHaveLength(0)
})

test('an approval names the version on the screen and starts the work once', async () => {
  const { press, text } = await show({ stage: 'waiting', version: 2 })

  await press('Approve and do it')
  expect(decided).toEqual([['s1', 'approve', 2, 't1']])
  expect(sent).toHaveLength(1)
  expect(asked[0]).toEqual(['project-workspaces:plan-done', { sessionId: 's1' }])
  expect(text()).toBe('')
})

test('a copy left behind after the approval is finished when the conversation opens', async () => {
  copies = [{ id: 'c1', sessionId: 's1' }]
  await refreshWorktrees('t1')
  await show({ stage: 'approved', version: 1 })
  expect(asked[0]).toEqual(['project-workspaces:plan-done', { sessionId: 's1' }])
  copies = []
  await refreshWorktrees('t1')
})

test('a plan decided elsewhere starts nothing and says so', async () => {
  const { press, text } = await show({ stage: 'waiting', version: 1 })

  result = 'changed'
  await press('Approve and do it')
  expect(sent).toHaveLength(0)
  expect(text()).toContain('already decided')
})

test('an empty change asks what to change; giving up sends nothing', async () => {
  const change = await show({ stage: 'waiting', version: 1 })

  await change.press('Change the plan')
  await change.press('Ask for a new plan')
  expect(change.text()).toContain('Say what to change.')
  expect(sent).toHaveLength(0)
  const leave = await show({ stage: 'waiting', version: 1 })

  await leave.press('Give up')
  expect(decided[0]?.[1]).toBe('abandon')
  expect(sent).toHaveLength(0)
  expect(leave.text()).toContain('Nothing was changed')
})
