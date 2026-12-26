import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BergaOperation, BergaResponse } from './contract'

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

let reply: () => Promise<BergaResponse>
const asked: { teamId: string; op: BergaOperation }[] = []

Object.assign(dom, {
  api: {
    mexericaBerga: (teamId: string, op: BergaOperation) => {
      asked.push({ teamId, op })

      return reply()
    },
  },
})

const { BergaRow } = await import('./BergaRow')
const { markNeedsComputer } = await import('./shell')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

beforeEach(() => {
  markNeedsComputer('team1', 'u1', false)
  markNeedsComputer('team2', 'u1', false)
  asked.length = 0
  dom.document.body.innerHTML = ''
})

async function render(
  teamId = 'team1',
  extra: { chatActive?: boolean; pending?: number; beside?: boolean; onCollapse?: () => void } = {},
) {
  const events: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const props = (team: string) => ({
    teamId: team,
    userId: 'u1',
    ...extra,
    onOpenSession: (id: string) => events.push(`session:${id}`),
    onOpenTower: () => events.push('tower'),
    onOpenComputers: () => events.push('computers'),
  })

  await act(() => root.render(createElement(BergaRow, { key: teamId, ...props(teamId) })))

  const button = (name: string) =>
    [...dom.document.querySelectorAll('button')].find(
      (node) => node.getAttribute('aria-label') === name || node.textContent?.trim() === name,
    ) as unknown as HTMLButtonElement | undefined
  const press = async (name: string) => {
    const node = button(name)

    assert.ok(node, `a "${name}" button`)
    await act(async () => node.click())
    await settle()
  }

  return {
    events,
    button,
    press,
    rerender: (team: string) =>
      act(() => root.render(createElement(BergaRow, { key: team, ...props(team) }))),
    unmount: () => act(() => root.unmount()),
  }
}

test('BERGA opens the person’s own conversation', async () => {
  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
  const rail = await render()

  await rail.press('Chat with Berga')
  assert.equal(asked[0].op.kind, 'chat')
  assert.deepEqual(rail.events, ['session:berga-1'])
  assert.equal(rail.button('Control tower'), undefined)
  await rail.unmount()
})

test('with no computer, the press offers to connect one or open the tower', async () => {
  reply = () => Promise.resolve({ ok: false, status: 409, message: 'No computer' })
  const rail = await render()

  await rail.press('Chat with Berga')
  assert.ok(rail.button('Connect a computer'))
  await rail.press('Open Control tower')
  assert.deepEqual(rail.events, ['tower'])
  await rail.press('Chat with Berga')
  await rail.press('Connect a computer')
  assert.deepEqual(rail.events, ['tower', 'computers'])
  await rail.unmount()
})

test('a reply that arrives after the team changed opens nothing', async () => {
  let release: ((value: BergaResponse) => void) | undefined

  reply = () =>
    new Promise((resolve) => {
      release = resolve
    })
  const rail = await render('team1')

  await rail.press('Chat with Berga')
  await rail.rerender('team2')
  await act(async () => release?.({ ok: true, value: { sessionId: 'old-team-chat' } }))
  await settle()
  assert.deepEqual(rail.events, [])
  await rail.unmount()
})

test('the row is one line with BERGA’s name and its quiet state', async () => {
  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
  const rail = await render()
  const row = dom.document.querySelector('[data-berga-row]')

  assert.ok(row)
  assert.match(row.textContent ?? '', /Berga/)
  assert.match(row.textContent ?? '', /Delegates work to your Bots/)
  assert.equal(row.querySelector('[aria-pressed="true"]'), null)
  assert.ok(row.querySelector('.berga-row'))
  assert.equal(row.querySelector('.berga-row[data-selected]'), null)
  await rail.unmount()
})

test('the open conversation marks the row as pressed', async () => {
  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
  const rail = await render('team1', { chatActive: true })

  assert.equal(rail.button('Chat with Berga')?.getAttribute('aria-pressed'), 'true')
  assert.ok(dom.document.querySelector('.berga-row[data-selected]'))
  await rail.unmount()
})

test('requests waiting on a decision show as a count that opens the tower', async () => {
  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
  const rail = await render('team1', { pending: 3 })

  assert.ok(
    dom.document
      .querySelector('[data-berga-status]')
      ?.textContent?.includes('3 requests waiting for your decision'),
  )
  await rail.press('Open Control tower')
  assert.deepEqual(rail.events, ['tower'])
  assert.deepEqual(asked, [])
  await rail.unmount()
})

test('with nothing waiting there is no count button', async () => {
  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
  const rail = await render('team1', { pending: 0 })

  assert.equal(rail.button('Open Control tower'), undefined)
  await rail.unmount()
})

test('opening the conversation turns the sidebar to Bots', async () => {
  const { sidebarMode, setSidebarMode } = await import('../../components/sidebar/sidebarModeStore')

  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
  setSidebarMode('team1', 2)
  const rail = await render()

  await rail.press('Chat with Berga')
  assert.equal(sidebarMode('team1', 1), 0)
  await rail.unmount()
})

test('opening Berga beside a chat leaves the current list selected', async () => {
  const { sidebarMode, setSidebarMode } = await import('../../components/sidebar/sidebarModeStore')

  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
  setSidebarMode('team1', 2)
  const rail = await render('team1', { beside: true })

  await rail.press('Chat with Berga')
  assert.deepEqual(rail.events, ['session:berga-1'])
  assert.equal(sidebarMode('team1', 1), 2)
  await rail.unmount()
})

test('the compact shortcut collapses the companion without reopening the conversation', async () => {
  let closed = false
  const rail = await render('team1', {
    beside: true,
    onCollapse: () => {
      closed = true
    },
  })

  assert.ok(dom.document.querySelector('.berga-row[data-compact]'))
  await rail.press('Collapse · Berga')
  assert.equal(closed, true)
  assert.deepEqual(asked, [])
  await rail.unmount()
})
