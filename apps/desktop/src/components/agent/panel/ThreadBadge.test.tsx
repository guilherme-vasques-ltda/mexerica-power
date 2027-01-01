// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentConversation } from '../../../api/agent-types'
import type { RuntimeExecution } from '../../../lib/runtimeExecution'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.assign(globalThis, { window: dom, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true })

let kept: Partial<AgentConversation> | undefined
let runtimes = new Map<string, RuntimeExecution>()

mock.module('../../../api', () => ({
  api: {
    agentGetConversation: () =>
      kept ? Promise.resolve({ title: 'Prices', ...kept }) : Promise.reject(new Error('no')),
  },
}))
mock.module('../../../lib/agentRuntimeStates', () => ({
  publishRuntimeStates: () => {},
  useAgentRuntimeStates: () => runtimes,
}))
mock.module('../../../mexerica/agent-exchanges/AgentExchangeButton', () => ({
  AgentExchangeButton: () => null,
}))
mock.module('../AgentAvatar', () => ({ AgentAvatar: () => null }))
mock.module('../MessageResponse', () => ({
  ChatLink: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
}))

const { createRoot } = await import('react-dom/client')
const { ThreadBadge } = await import('./ThreadBadge')

const turn = (ended: 'normal' | 'failed') => ({
  workExecution: { lastTurn: { at: '2026-12-31T00:01:00Z', ended } },
})
const report = {
  taskReport: { id: 'r', status: 'done', summary: 's', at: '2026-12-31T00:00:00Z' },
}

async function mount() {
  const threadId = crypto.randomUUID()
  const box = document.createElement('div')
  const root = createRoot(box)
  const render = () =>
    act(async () => {
      root.render(
        <ThreadBadge
          teamId="t"
          part={{
            type: 'tool',
            toolCallId: 'c',
            toolName: 'create_thread',
            state: 'output-available',
            input: { title: 'Prices' },
            output: { threadId },
          }}
        />,
      )
      await Bun.sleep(5)
    })

  return {
    threadId,
    render,
    text: () => box.textContent ?? '',
    close: () => act(() => root.unmount()),
  }
}

test('a job is done only by its record, also after the server forgot how its turn ended', async () => {
  const idle: RuntimeExecution = { state: 'idle', schemaVersion: 2 }

  for (const [record, said] of [
    [{ ...report, ...turn('normal') }, 'Done'],
    [{ ...report, ...turn('failed') }, 'Failed'],
    [turn('normal'), 'Unconfirmed'],
    [undefined, 'Unavailable'],
  ] as const) {
    kept = record as Partial<AgentConversation> | undefined
    const badge = await mount()

    runtimes = new Map([[badge.threadId, idle]])
    await badge.render()
    assert.ok(badge.text().endsWith(said), `${badge.text()} should end with ${said}`)
    await badge.close()
  }
})

test('the report a job leaves as it stops is read once more', async () => {
  kept = {}
  const badge = await mount()

  runtimes = new Map([[badge.threadId, { state: 'active', schemaVersion: 2 }]])
  await badge.render()
  assert.ok(badge.text().endsWith('Running'))
  kept = report as Partial<AgentConversation>
  runtimes = new Map([[badge.threadId, { state: 'idle', schemaVersion: 2 }]])
  await badge.render()
  await badge.render()
  assert.ok(badge.text().endsWith('Done'), badge.text())
  await badge.close()
})
