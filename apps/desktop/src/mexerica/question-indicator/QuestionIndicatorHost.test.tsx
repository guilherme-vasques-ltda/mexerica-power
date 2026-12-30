import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { PendingQuestionIndicator } from '../../../shared/mexerica/question-indicator.ts'
import type { AgentConversation } from '../../api/agent-types.ts'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom)) {
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
}
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

const reports: (PendingQuestionIndicator | null)[] = []

Reflect.set(dom, 'api', {
  mexericaQuestionIndicator: async (value: PendingQuestionIndicator | null) => {
    reports.push(value)
  },
})

let enabled = true
let active = true
let silenced = false
let updated = 1
const question = {
  sessionId: 'session',
  isOwner: true,
  inputRequests: [
    { id: 'question', status: 'open', question: 'Private', askedAt: '2026-12-29T00:00:00Z' },
  ],
} as AgentConversation
let listing = [question]

mock.module('../../app/workspace/WorkspacePaneContext', () => ({
  useWorkspacePane: () => ({ active }),
}))
mock.module('../../lib/platform', () => ({ isMac: true }))
mock.module('../../views/inbox/useInbox', () => ({
  useAnsweredOnDevice: () => new Map(),
  useInboxListing: () => ({ isSuccess: true, data: listing, dataUpdatedAt: updated }),
}))
mock.module('../notice-silence/useNoticeSilence', () => ({
  useNoticeSilence: () => ({
    isSuccess: true,
    data: { supported: true, silencedUntil: silenced ? 'manual' : null },
  }),
  useActiveSilence: (until: unknown) => until,
}))
mock.module('../voice/voice-to-text', () => ({
  currentVoiceToTextAccount: () => 'user@https://workspace.example',
}))
mock.module('./preference', () => ({ questionIndicator: { use: () => enabled } }))

const { createRoot } = await import('react-dom/client')
const { QuestionIndicatorHost } = await import('./QuestionIndicatorHost')

test('a report follows the active pane, disappearing on silence, resolution or the device setting', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const render = () => act(() => root.render(<QuestionIndicatorHost teamId="team" userId="user" />))

  try {
    await render()
    assert.deepEqual(reports.at(-1), {
      count: 1,
      owner: 'user@https://workspace.example',
      sessionId: 'session',
      questionId: 'question',
      teamId: 'team',
    })
    silenced = true
    await render()
    assert.equal(reports.at(-1), null)

    silenced = false
    await render()
    assert.equal(reports.at(-1)?.count, 1)

    listing = []
    updated += 1
    await render()
    assert.equal(reports.at(-1), null)

    listing = [question]
    updated += 1
    await render()
    assert.equal(reports.at(-1)?.count, 1)
    active = false
    await render()
    assert.equal(reports.at(-1), null)

    active = true
    await render()
    assert.equal(reports.at(-1)?.count, 1)
    enabled = false
    await render()
    assert.equal(reports.at(-1), null)
  } finally {
    await act(() => root.unmount())
  }
})
