import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { withChatSections } from '../../components/sidebar/chat-sections'
import { CurrentUserContext } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { botSubtasksOf } from './bot-subtasks'
import { homeKeys } from './queries'
import { consultationRows, useConsultations } from './useConsultations'

import type { Item } from '../../components/sidebar/types'
import type { UserInfo } from '../../types'
import type { Consultation } from '../engine/consultations'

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

test('only the exact named Bot can receive an excerpt; drafts belong to one team and account', async () => {
  const node = document.createElement('div')
  const root = createRoot(node)
  const turn = { sessionId: 'ada', turnId: 'one' }
  const other = { sessionId: 'other', turnId: 'two' }
  const data = { items: [], eligible: [turn, other] }
  const session = { sessionId: 'ada', avatar: 'face', title: 'Ada' }
  const scope = { teamId: 'team', userId: 'owner' }
  const channel = { ...session, title: 'Channel', kind: 'channel' as const }

  assert.equal(consultationRows(scope, data, [channel]), null)
  assert.equal(consultationRows(scope, data, [{ ...session, title: ' ' }]), null)
  assert.equal(consultationRows(scope, data, [{ ...session, isOwner: false }]), null)
  assert.equal(consultationRows(scope, data, [session, { ...session, sessionId: 'other' }]), null)
  const render = async (owner: typeof scope) => {
    const consultations = consultationRows(owner, data, [
      session,
      { ...channel, sessionId: 'other' },
    ])

    assert.deepEqual(consultations?.eligible, [turn])
    await act(() =>
      root.render(<BotSubtasks items={[]} onSelect={assert.fail} consultations={consultations} />),
    )
  }

  await render(scope)
  await act(() => node.querySelector('button')?.click())
  assert.match(node.textContent ?? '', /Consultation · Ada/)
  assert.doesNotMatch(node.textContent ?? '', /Channel/)
  for (const next of [
    { ...scope, userId: 'new' },
    { teamId: 'changed', userId: 'new' },
  ]) {
    const field = node.querySelector('textarea')

    assert.ok(field)
    await act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        dom.HTMLTextAreaElement.prototype,
        'value',
      )?.set

      setter?.call(field, 'draft')
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    assert.match(node.textContent ?? '', /5 \/ 2048 bytes/)
    await render(next)
    assert.equal(node.querySelector('textarea')?.value, '')
  }
  await act(() => root.unmount())
})

test('disabled Engine ignores cached consultation data and does not request the new route', async () => {
  const node = document.createElement('div')
  const root = createRoot(node)
  const user = { id: 'viewer' } as UserInfo
  const teamId = 'team'
  let requests = 0

  function Trial() {
    const data = useConsultations(teamId)

    return data ? 'offered' : null
  }

  Object.assign(window, { api: { consultations: () => requests++ } })
  queryClient.setQueryData(queryKeys.engineEnabled(user.id), true)
  queryClient.setQueryData(homeKeys.consultations(teamId, user.id), {
    items: [],
    eligible: [{ sessionId: 'ada', turnId: 'turn' }],
  })
  await act(() =>
    root.render(
      <CurrentUserContext.Provider value={user}>
        <Trial />
      </CurrentUserContext.Provider>,
    ),
  )
  assert.equal(node.textContent, '')
  assert.equal(requests, 0)
  await act(() => root.unmount())
  queryClient.clear()
})

test('consultations use the same fold without navigation, markup or an automatic excerpt', async () => {
  const node = document.createElement('div')
  const root = createRoot(node)
  const calls: unknown[] = []
  const scope = { teamId: 'team', userId: 'owner' }
  const running: Consultation = {
    sessionId: 'ada',
    turnId: 'one',
    status: 'running',
    startedAt: '2026-12-14T09:15:00Z',
    reserved: 9,
    confirmed: 1,
  }
  const result = '<a href="#">untrusted</a>'
  const items = [running, { ...running, turnId: 'two', status: 'completed' as const, result }]

  Object.assign(window, {
    api: {
      consultation: async (...args: unknown[]) => {
        calls.push(args)

        return running
      },
    },
  })
  await act(() =>
    root.render(
      <BotSubtasks
        items={[child]}
        onSelect={assert.fail}
        consultations={{
          scope,
          names: new Map([['ada', 'Ada']]),
          items,
          eligible: [{ sessionId: 'ada', turnId: 'three' }],
        }}
      />,
    ),
  )
  assert.equal(node.querySelectorAll('button').length, 1)
  await act(() => node.querySelector('button')?.click())
  assert.equal(node.querySelectorAll('[aria-expanded]').length, 1)
  assert.match(node.textContent ?? '', /Consultation · Ada.*9 reserved · 1 confirmed/)
  assert.ok(node.textContent?.includes(result))
  assert.equal(node.querySelector('a'), null)
  const field = node.querySelector('textarea')
  const buttons = [...node.querySelectorAll('button')]
  const send = buttons.find((button) => button.textContent === 'Send excerpt')
  const stops = buttons.filter((button) => button.textContent === 'Stop')

  assert.equal(field?.value, '')
  assert.ok(send?.disabled)
  assert.equal(stops.length, 1)
  assert.deepEqual(calls, [])
  await act(() => stops[0].click())
  assert.deepEqual(calls, [[scope, { kind: 'stop', sessionId: 'ada', turnId: 'one' }]])
  await act(() => root.unmount())
})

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
