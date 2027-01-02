import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { parseSkillAlertNotices, parseSkillAlerts } from '../../../shared/mexerica/skill-alerts.ts'

import type { SkillAlert, SkillAlerts } from '../../../shared/mexerica/skill-alerts.ts'
import type { TeamSkillSummary } from '../../api'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: { getItem: () => null, setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const alert: SkillAlert = {
  name: 'invoices',
  digest: 'a'.repeat(64),
  reason: 'remote_execution',
  stopped: false,
  decision: null,
}
let stored: SkillAlerts = { canDecide: true, alerts: [alert] }
const decided: unknown[] = []

Object.assign(dom, {
  api: {
    mexericaSkillAlerts: async () => stored,
    mexericaSkillAlertDecide: async (...args: unknown[]) => {
      decided.push(args)
      stored = { canDecide: true, alerts: [{ ...alert, decision: 'stop' }] }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { useSkillAlerts } = await import('./useSkillAlerts')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function show() {
  function Page() {
    const alerts = useSkillAlerts('team', 'team', null)
    const [name] = alerts.columns([{ key: 'name', header: 'Name', render: (row) => row.name }])

    return (
      <>
        <p>{name?.render({ name: 'invoices' } as TeamSkillSummary)}</p>
        <div>{alerts.pane('invoices')}</div>
      </>
    )
  }

  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)
  const client = new QueryClient()

  await act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    ),
  )
  await settle()

  return {
    node,
    mark: () => node.querySelector('p')?.textContent,
    buttons: () => [...node.querySelectorAll('button')],
    close: async () => {
      await act(() => root.unmount())
      client.clear()
    },
  }
}

test('a skill in use says why it needs a decision, and obeys it', async () => {
  const page = await show()

  assert.equal(page.mark(), 'invoicesNeeds your decision')
  assert.match(page.node.textContent ?? '', /downloads a program.*Agents still use it/u)
  const [, stop] = page.buttons()

  await act(async () => stop?.click())
  await settle()
  assert.deepEqual(decided, [['team', 'team', 'invoices', alert.digest, 'stop']])
  assert.equal(page.mark(), 'invoicesStopped')
  assert.deepEqual(
    page.buttons().map((button) => button.textContent),
    ['Keep using'],
  )
  await page.close()
})

test('a harmful skill and a member without the role get no choice', async () => {
  stored = {
    canDecide: true,
    alerts: [{ ...alert, reason: 'credential_transfer', stopped: true }],
  }
  const harmful = await show()

  assert.equal(harmful.mark(), 'invoicesStopped')
  assert.match(harmful.node.textContent ?? '', /sends your keys.*no longer use this skill/u)
  assert.equal(harmful.buttons().length, 0)
  await harmful.close()

  stored = { canDecide: false, alerts: [alert] }
  const member = await show()

  assert.match(member.node.textContent ?? '', /An administrator of the team decides/u)
  assert.equal(member.buttons().length, 0)
  await member.close()
})

test('what this app cannot read is left out', () => {
  assert.deepEqual(parseSkillAlerts({ canDecide: true, alerts: [alert, { name: 'x' }, null] }), {
    canDecide: true,
    alerts: [alert],
  })
  assert.deepEqual(parseSkillAlerts(undefined), { canDecide: false, alerts: [] })
  assert.deepEqual(
    parseSkillAlertNotices({ notices: [{ ...alert, id: 'i', teamId: 't' }, alert] }),
    [{ ...alert, id: 'i', teamId: 't' }],
  )
})
