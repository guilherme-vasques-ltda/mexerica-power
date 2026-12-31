import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentConversation } from '../../api/agent-types'
import type { WorkExecution } from './types'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.assign(globalThis, { window: dom, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true })
mock.module('../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))

const { createRoot } = await import('react-dom/client')
const { subTasksSection } = await import('../work-tree/subTasksSection')

const execution: WorkExecution = {
  asked: {
    at: '2026-12-01T00:00:00Z',
    agentChosen: false,
    model: { value: 'opus', source: 'chosen', applied: true },
    effort: { value: 'high', source: 'inherited', applied: false },
  },
  lastTurn: {
    at: '2026-12-01T00:01:00Z',
    ended: 'normal',
    runtimeLabel: 'Codex in Studio',
    models: ['claude-sonnet-5-5', 'claude-haiku-5'],
    comparison: 'different',
    repicked: true,
  },
}
const chat = (sessionId: string, workExecution?: WorkExecution) =>
  ({
    sessionId,
    parentSessionId: 'root',
    title: sessionId,
    lastActiveAt: `2026-12-01T00:00:0${sessionId === 'new' ? '2' : '1'}Z`,
    workExecution,
  }) as AgentConversation

async function mount(chats: AgentConversation[]) {
  const node = document.createElement('div')

  document.body.append(node)
  const root = createRoot(node)
  const opened: string[] = []
  const section = subTasksSection({
    team: { chats, listing: 'ready' },
    teamId: 'team',
    sessionId: 'root',
    userId: `user-${crypto.randomUUID()}`,
    runtimeStates: new Map(),
    onOpen: (id) => opened.push(id),
  })

  await act(() => root.render(section?.content))
  const item = (title: string) =>
    node.querySelector<HTMLButtonElement>(`[role="treeitem"][title="${title}"]`)!
  const press = async (key: string, shiftKey = false) => {
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new dom.KeyboardEvent('keydown', {
          key,
          shiftKey,
          bubbles: true,
          cancelable: true,
        }) as unknown as KeyboardEvent,
      )
      await Bun.sleep(20)
    })
  }
  const popup = () => document.querySelector<HTMLElement>('[role="dialog"]')
  const close = async () => {
    await act(() => root.unmount())
    node.remove()
  }

  return { node, item, press, popup, opened, close }
}

test('the tree keeps one Tab stop, and each name says how to reach the details', async () => {
  const view = await mount([chat('new', execution), chat('old')])
  const stops = [...view.node.querySelectorAll('button')].filter((button) => button.tabIndex === 0)

  assert.equal(stops.length, 1)
  const name = view.item('new').getAttribute('aria-label')!

  assert.match(name, /Differs from asked · Configured: claude-sonnet-5-5 \+1 · Codex in Studio/)
  assert.match(name, /Shift\+F10 for details/)
  assert.doesNotMatch(view.item('old').getAttribute('aria-label')!, /Asked|reported|F10/)
  assert.equal(view.node.querySelectorAll('[data-details]').length, 1, 'old server: no button')
  await view.close()
})

for (const [key, shift] of [
  ['F10', true],
  ['ContextMenu', false],
] as const)
  test(`${key} opens the details and Escape returns to the row`, async () => {
    const view = await mount([chat('new', execution)])

    await act(() => view.item('new').focus())
    await view.press(key, shift)
    const text = view.popup()!.textContent!

    assert.match(text, /Asked for when delegated.*opus \(chosen\)/)
    assert.match(text, /Last turn.*claude-sonnet-5-5.*claude-haiku-5.*does not confirm which/)
    assert.match(text, /Could not be applied.*Effort: high/)
    assert.match(text, /not the one asked for.*changed after this was delegated/)
    await view.press('Escape')
    assert.equal(view.popup(), null)
    assert.equal(document.activeElement, view.item('new'))
    await view.close()
  })

test('a model that answered is confirmed, without the caveat', async () => {
  const view = await mount([
    chat('new', { lastTurn: { ...execution.lastTurn!, modelSource: 'responded' } }),
  ])

  await act(() => view.item('new').focus())
  await view.press('F10', true)
  const text = view.popup()!.textContent!

  assert.match(view.item('new').getAttribute('aria-label')!, /Confirmed: claude-sonnet-5-5/)
  assert.match(text, /Confirmed in the last turn/)
  assert.doesNotMatch(text, /does not confirm which/)
  await view.close()
})

test('the popover leads to the step, where the model picker is', async () => {
  const view = await mount([chat('new', { lastTurn: { ...execution.lastTurn!, models: null } })])

  await act(() => view.item('new').focus())
  await view.press('F10', true)
  assert.match(view.popup()!.textContent!, /Nothing was recorded.*did not report the model/)
  const open = [...view.popup()!.querySelectorAll('button')].find(
    (button) => button.textContent === 'Open this step',
  )!

  await act(() => open.click())
  assert.deepEqual(view.opened, ['new'])
  await view.close()
})
