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

const asked: { teamId: string; op: BergaOperation }[] = []

Object.assign(dom, {
  api: {
    mexericaBerga: (teamId: string, op: BergaOperation) => {
      asked.push({ teamId, op })

      return Promise.resolve<BergaResponse>({ ok: false, status: 500, message: 'unused' })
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
    onOpenBots: () => events.push('bots'),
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

test('the Mexerica symbol opens Bots, then a line, then the Control tower', async () => {
  const rail = await render()
  const parts = [...dom.document.querySelectorAll('[data-berga-rail] > *')].map((node) =>
    node.tagName === 'DIV' ? 'line' : node.getAttribute('aria-label'),
  )

  assert.deepEqual(parts, ['Bots', 'line', 'Control tower'])
  assert.ok(rail.button('Bots')?.querySelector('img[src$="mexerica-simbolo.svg"]'))
  assert.equal(rail.button('Chat with Berga'), undefined, 'BERGA opens from its card in the list')
  await rail.press('Bots')
  await rail.press('Control tower')
  assert.deepEqual(rail.events, ['bots', 'tower'])
  assert.equal(asked.length, 0, 'the rail asks the server nothing')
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
