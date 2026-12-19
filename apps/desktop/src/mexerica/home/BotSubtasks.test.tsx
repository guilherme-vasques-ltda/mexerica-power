import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { withChatSections } from '../../components/sidebar/chat-sections'

import { botSubtasksOf } from './bot-subtasks'

import type { Item } from '../../components/sidebar/types'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
const { createRoot } = await import('react-dom/client')
const { BotSubtasks } = await import('./BotSubtasks')

const bot: Item = { key: 'agent-session:ada', label: 'Ada', enabled: true, bot: true }
const task: Item = { key: 'agent-session:plan', label: 'Plan', enabled: true }
const child: Item = { ...task, key: 'agent-session:check', label: 'Check', parentKey: bot.key }

test('only visible Bot descendants open from Tasks, once, under their original Bot name', async () => {
  const node = document.createElement('div')
  const root = createRoot(node)
  const opened: string[] = []
  const render = async (items: Item[]) => {
    const sections = withChatSections([{ title: 'Agents', items }])

    await act(() =>
      root.render(
        <BotSubtasks items={botSubtasksOf(sections)} onSelect={(key) => opened.push(key)} />,
      ),
    )

    return sections
  }

  await render([task, child])
  assert.equal(node.textContent, '')
  const sections = await render([
    bot,
    { key: 'room', label: 'Group', enabled: true, channel: true },
    task,
    { ...child, dot: 'waiting' },
    { ...task, key: 'leaf', label: 'Review', parentKey: child.key },
  ])

  assert.deepEqual(
    sections.find((s) => s.title === 'Tasks')?.items.map((i) => i.key),
    [task.key],
  )
  const toggle = node.querySelector('button')

  assert.ok(toggle)
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(node.querySelectorAll('button').length, 1)
  await act(() => toggle.click())
  const rows = [...node.querySelectorAll('button')].slice(1)

  assert.equal(rows.length, 2)
  assert.match(rows[0].textContent ?? '', /Check.*Ada.*1 waiting for you/)
  assert.match(rows[1].textContent ?? '', /Review.*Ada/)
  await act(() => rows[0].click())
  assert.deepEqual(opened, [child.key])
  await render([task, bot])
  assert.equal(node.textContent, '')
  await act(() => root.unmount())
})

const subtleWaiting = (key: string, label: string, extra: Partial<Item> = {}): Item => ({
  ...task,
  key: `agent-session:${key}`,
  label,
  parentKey: bot.key,
  botNested: true,
  botOrigin: 'Ada',
  ...extra,
})

const noop = () => undefined

const renderSubtasks = async (items: Item[]) => {
  const { setSidebarStatusCounters } = await import('./sidebarStatusPreference')
  const node = document.createElement('div')

  document.body.append(node)
  const root = createRoot(node)

  await act(() => root.render(<BotSubtasks items={items} onSelect={noop} />))

  return {
    node,
    toggle: () => node.querySelector('button') as HTMLButtonElement,
    pills: (scope: ParentNode = node) =>
      [...scope.querySelectorAll('[data-sidebar-status]')] as HTMLElement[],
    pill: (kind: 'waiting' | 'failed', scope: ParentNode = node) =>
      scope.querySelector(`[data-sidebar-status="${kind}"]`) as HTMLElement | null,
    number: (el: HTMLElement) => el.querySelector('[aria-hidden="true"]')?.textContent,
    label: (el: HTMLElement) => el.querySelector('.sr-only')?.textContent,
    reset: async () => {
      await act(() => root.unmount())
      setSidebarStatusCounters(true)
      node.remove()
    },
    setPreference: setSidebarStatusCounters,
  }
}

test('a folded sub-tasks heading sums what is waiting and failed, and the rows show their own', async () => {
  const items = [
    subtleWaiting('check', 'Check', { dot: 'waiting' }),
    subtleWaiting('deploy', 'Deploy', { dot: 'waiting' }),
    subtleWaiting('build', 'Build', { failed: true }),
  ]
  const view = await renderSubtasks(items)
  const waiting = view.pill('waiting') as HTMLElement
  const failed = view.pill('failed') as HTMLElement

  assert.equal(view.label(waiting), '2 waiting for you')
  assert.equal(view.number(waiting), '2')
  assert.equal(view.label(failed), '1 failed')
  assert.equal(view.pills().length, 2)
  await act(() => view.toggle().click())
  const rows = [...view.node.querySelectorAll('button')].slice(1)

  assert.equal(rows.length, 3)
  assert.equal(view.pills(view.toggle().parentElement ?? view.node).length, 0)
  assert.equal(view.number(view.pill('waiting', rows[0]) as HTMLElement), '1')
  assert.equal(view.number(view.pill('waiting', rows[1]) as HTMLElement), '1')
  assert.equal(view.label(view.pill('failed', rows[2]) as HTMLElement), '1 failed')
  await view.reset()
})

test('with the preference off the sub-tasks show no counters folded or open', async () => {
  const items = [subtleWaiting('check', 'Check', { dot: 'waiting', failed: true })]
  const view = await renderSubtasks(items)

  await act(() => view.setPreference(false))
  await act(() => view.toggle().click())
  assert.equal(view.pills().length, 0)
  await act(() => view.toggle().click())
  assert.equal(view.pills().length, 0)
  await view.reset()
})
