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

const { BergaRail } = await import('./BergaRail')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

beforeEach(() => {
  asked.length = 0
  dom.document.body.innerHTML = ''
})

async function render(teamId = 'team1') {
  const events: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const props = (team: string) => ({
    teamId: team,
    userId: 'u1',
    towerActive: false,
    onOpenSession: (id: string) => events.push(`session:${id}`),
    onOpenTower: () => events.push('tower'),
    onOpenComputers: () => events.push('computers'),
  })

  await act(() => root.render(createElement(BergaRail, { key: teamId, ...props(teamId) })))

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
      act(() => root.render(createElement(BergaRail, { key: team, ...props(team) }))),
    unmount: () => act(() => root.unmount()),
  }
}

test('BERGA sits above the Control tower and opens the person’s own conversation', async () => {
  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
  const rail = await render()
  const labels = [...dom.document.querySelectorAll('[data-berga-rail] button')].map((node) =>
    node.getAttribute('aria-label'),
  )

  assert.deepEqual(labels.slice(0, 2), ['Chat with Berga', 'Control tower'])
  await rail.press('Chat with Berga')
  assert.equal(asked[0].op.kind, 'chat')
  assert.deepEqual(rail.events, ['session:berga-1'])
  await rail.press('Control tower')
  assert.deepEqual(rail.events, ['session:berga-1', 'tower'])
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

test('the existing brief marks only this team’s tower, respecting quiet hours and focus without extra reads', async () => {
  const { queryClient } = await import('../../lib/query/client')
  const { bergaKeys } = await import('./queries')
  const { parseBrief } = await import('./contract')
  const update = (quiet: boolean, focus: boolean) =>
    queryClient.setQueryData(
      bergaKeys.brief('team1', 'u1'),
      parseBrief({ items: [], autonomySuggested: true, quiet, preferences: { focus } }),
    )

  update(false, false)
  const rail = await render()

  await rail.press('Control tower: automatic approval suggested')
  assert.deepEqual(rail.events, ['tower'])
  await act(async () => {
    update(true, false)
  })
  await settle()
  assert.ok(rail.button('Control tower'))
  await act(async () => {
    update(false, true)
  })
  await settle()
  assert.ok(rail.button('Control tower'))
  await act(async () => {
    update(false, false)
  })
  await settle()
  assert.ok(rail.button('Control tower: automatic approval suggested'))
  await rail.rerender('team2')
  assert.ok(rail.button('Control tower'))
  assert.deepEqual(asked, [])
  await rail.unmount()
  queryClient.clear()
})
