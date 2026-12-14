import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { withChatSections } from '../../components/sidebar/chat-sections'

import { botSubtasksOf } from './bot-subtasks'

import type { Item } from '../../components/sidebar/types'

const dom = new Window()

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
})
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
    { key: 'room', label: 'Group', enabled: true, channel: true, channelAgentIds: ['ada'] },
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
  assert.match(rows[0].textContent ?? '', /Check.*Ada.*Waiting for you/)
  assert.match(rows[1].textContent ?? '', /Review.*Ada/)
  await act(() => rows[0].click())
  assert.deepEqual(opened, [child.key])
  await render([task, bot])
  assert.equal(node.textContent, '')
  await act(() => root.unmount())
})
