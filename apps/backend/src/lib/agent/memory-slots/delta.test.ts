// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test, spyOn } from 'bun:test'

import * as agentDb from '@/lib/agent/db'

import { admitDelta, prepareDelta } from './delta'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

test('only admitted context is suppressed and metrics do not carry text', () => {
  const events = spyOn(agentDb, 'recordAgentEvent').mockImplementation(() => {})
  const session = {
    userId: 'owner',
    teamId: 'org',
    conversationId: 'task',
    openabSessionId: 'attached',
    endpoint: { runtimeId: 'live' },
  } as TeamSession
  const text = 'private marker'
  const select = (value = text) =>
    prepareDelta(session, [{ id: 'one', text: value, mode: 'profile' }], (items) => items[0]?.text)

  try {
    expect(select()).toBe(text)
    expect(select()).toBe(text)
    admitDelta(session, 'another context')
    expect(select()).toBe(text)
    admitDelta(session, text)
    expect(select()).toBeUndefined()
    admitDelta(session, undefined)
    expect(events.mock.calls.map(([e]) => e.data?.included)).toEqual([1, 0])
    expect(JSON.stringify(events.mock.calls)).not.toContain(text)
    expect(select('corrected')).toBe('corrected')
    session.openabSessionId = 'reattached'
    expect(select()).toBe(text)
  } finally {
    events.mockRestore()
  }
})
