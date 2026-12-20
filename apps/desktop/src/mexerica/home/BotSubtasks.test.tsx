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
  assert.match(rows[0].textContent ?? '', /Check.*Ada/)
  assert.equal(rows[0].querySelector('[data-sidebar-status]'), null)
  assert.equal(
    rows[0].querySelector('[role="img"]')?.getAttribute('aria-label'),
    'Needs your input',
    'a single waiting sub-task keeps only the orange dot',
  )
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
    number: (el: HTMLElement) => {
      const copy = el.cloneNode(true) as HTMLElement

      for (const hidden of copy.querySelectorAll('.sr-only')) hidden.remove()

      return copy.textContent?.trim() ?? ''
    },
    label: (el: HTMLElement) =>
      el.querySelector('.sr-only')?.textContent ??
      el.querySelector('[aria-label]')?.getAttribute('aria-label') ??
      '',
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
  assert.match(waiting.innerHTML, /\bh-5\b/)
  assert.match(waiting.innerHTML, /\bbg-action-primary\b/)
  assert.equal(view.label(failed), '1 failed')
  assert.equal(view.number(failed), '1')
  assert.ok(failed.querySelector('svg'))
  assert.match(failed.className, /text-status-danger/)
  assert.doesNotMatch(failed.className, /bg-status-danger/)
  assert.equal(view.pills().length, 2)
  await act(() => view.toggle().click())
  const rows = [...view.node.querySelectorAll('button')].slice(1)

  assert.equal(rows.length, 3)
  assert.equal(view.pills(view.toggle().parentElement ?? view.node).length, 0)
  assert.equal(view.pill('waiting', rows[0]), null)
  assert.equal(
    rows[0].querySelector('[role="img"]')?.getAttribute('aria-label'),
    'Needs your input',
    'the single waiting row keeps only its orange dot',
  )
  assert.equal(view.pill('waiting', rows[1]), null)
  const failedRow = view.pill('failed', rows[2]) as HTMLElement

  assert.equal(view.number(failedRow), '')
  assert.equal(view.label(failedRow), 'Failed')
  assert.ok(failedRow.querySelector('svg'))
  assert.match(failedRow.className, /text-status-danger/)
  await view.reset()
})

test('an open failed sub-task replaces its own gray alert with one danger alert', async () => {
  const items = [
    subtleWaiting('build', 'Build', {
      failed: true,
      trailing: <span data-own-alert>own alert</span>,
    }),
  ]
  const view = await renderSubtasks(items)

  await act(() => view.toggle().click())
  const rows = [...view.node.querySelectorAll('button')].slice(1)
  const row = rows[0]

  assert.equal(row.querySelector('[data-own-alert]'), null)
  const failed = view.pill('failed', row) as HTMLElement

  assert.equal(view.number(failed), '')
  assert.equal(view.label(failed), 'Failed')
  assert.equal(view.pills(row).length, 1)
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
