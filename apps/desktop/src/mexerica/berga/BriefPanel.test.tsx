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

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
let saved = true
let calls: BergaOperation[] = []

const brief = () => ({
  items: [
    {
      id: 's.sig-1.imminent',
      title: 'Reunião em 4 min',
      detail: 'Pauta curta pronta.',
      sessionId: 'chat-1',
      at: '2026-12-11T10:00:00Z',
      urgent: true,
      held: false,
      source: 'calendar',
      kind: 'meeting',
      verified: ['Lembrete do gatilho escolhido'],
      unverified: ['Link da reunião'],
    },
    {
      id: 'digest.2026-12-11',
      title: 'Resumo do dia',
      detail: '2 tarefas prontas.',
      at: '2026-12-11T09:00:00Z',
      urgent: false,
      held: true,
      source: 'tasks',
      verified: [],
      unverified: [],
    },
  ],
  preferences: {
    calendar: true,
    email: false,
    git: false,
    quietStart: 1320,
    quietEnd: 480,
    timeZone: saved ? zone : 'America/Sao_Paulo',
    focus: false,
    digest: true,
  },
  preferencesSaved: saved,
  sources: { calendar: 'watching', email: 'off', git: 'off' },
  quiet: false,
  interrupt: true,
  cadence: { everyDays: 2, ignored: 1 },
  generatedAt: '2026-12-11T10:00:00Z',
})

Object.assign(dom, {
  api: {
    mexericaBerga: (_team: string, op: BergaOperation): Promise<BergaResponse> => {
      calls.push(op)

      return Promise.resolve({ ok: true, value: brief() })
    },
  },
})

const { BriefPanel, UrgentNotices } = await import('./BriefPanel')
const { minuteOptions } = await import('./brief-model')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

beforeEach(() => {
  queryClient.clear()
  calls = []
  saved = true
  dom.document.body.innerHTML = ''
})

async function render(component: typeof BriefPanel) {
  const opened: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(component, {
        teamId: 'team1',
        userId: 'u1',
        onOpenSession: (id: string) => opened.push(id),
      }),
    ),
  )
  await settle()
  const find = (name: string) =>
    [...dom.document.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === name || node.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined
  const press = async (name: string) => {
    const node = find(name)

    assert.ok(node, `a "${name}" button`)
    await act(async () => node.click())
    await settle()
  }

  return { container, opened, find, press, unmount: () => act(() => root.unmount()) }
}

test('quiet hours are minutes after midnight, every half hour plus the saved one', () => {
  const options = minuteOptions(1325)

  assert.equal(options[0].label, '00:00')
  assert.ok(options.some((option) => option.value === '1320' && option.label === '22:00'))
  assert.ok(options.some((option) => option.value === '1325' && option.label === '22:05'))
  assert.equal(options.length, 49)
})

test('notices show what was checked, mark it opened and open the conversation', async () => {
  const panel = await render(BriefPanel)
  const text = () => panel.container.textContent ?? ''

  assert.match(text(), /Calendar · Watching/)
  assert.match(text(), /Held by quiet hours/)
  assert.match(text(), /every 2 days/)
  await panel.press('What was checked')
  assert.match(text(), /Not verified/)
  assert.match(text(), /Link da reunião/)
  assert.deepEqual(calls.at(-1), { kind: 'opened', id: 's.sig-1.imminent' })
  await panel.press('Open')
  assert.deepEqual(panel.opened, ['chat-1'])
  await panel.press('Dismiss')
  assert.equal(calls.at(-1)?.kind, 'dismiss')
  await panel.unmount()
})

test('focus is one switch away and settings save with PUT preferences', async () => {
  const panel = await render(BriefPanel)
  const focus = panel.container.querySelector(
    '[role="switch"][aria-label="Focus"]',
  ) as unknown as HTMLButtonElement | null

  assert.ok(focus)
  await act(async () => focus.click())
  await settle()
  assert.deepEqual(calls.at(-1), { kind: 'preferences', preferences: { focus: true } })
  await panel.press('Notice settings')
  assert.match(panel.container.textContent ?? '', /Daily summary/)
  await panel.unmount()
})

test('the first read sends this computer’s time zone once, before anything was saved', async () => {
  saved = false
  const panel = await render(BriefPanel)

  await settle()
  const zones = calls.filter((op) => op.kind === 'preferences')

  if (zone === 'America/Sao_Paulo') assert.equal(zones.length, 0)
  else assert.deepEqual(zones, [{ kind: 'preferences', preferences: { timeZone: zone } }])
  await panel.unmount()
})

test('the urgent band lists only what may interrupt now', async () => {
  const band = await render(UrgentNotices)
  const text = band.container.textContent ?? ''

  assert.match(text, /Needs you now/)
  assert.match(text, /Reunião em 4 min/)
  assert.doesNotMatch(text, /Resumo do dia/)
  await band.unmount()
})
