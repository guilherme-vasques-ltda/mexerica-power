// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { conversationCanAskDeliverables, newestWalkthrough } from './summary.ts'

import type { DeliverableSummary } from './contract.ts'

const guide = (id: string, extra: Partial<DeliverableSummary> = {}): DeliverableSummary => ({
  id,
  projectId: '00000000-0000-4000-8000-000000000001',
  folder: 'Revisões',
  kind: 'walkthrough',
  title: id,
  status: 'done',
  link: null,
  source: { by: 'bot', userId: 'ana', sessionId: 's1' },
  revision: 1,
  createdAt: '2026-12-18T12:00:00.000Z',
  updatedAt: '2026-12-18T12:00:00.000Z',
  canManage: true,
  ...extra,
})

test('the newest walkthrough of that conversation wins, ignoring other sessions and kinds', () => {
  const items = [
    guide('older', { createdAt: '2026-12-17T12:00:00.000Z' }),
    guide('newest', { createdAt: '2026-12-19T12:00:00.000Z' }),
    guide('other-session', {
      createdAt: '2026-12-20T12:00:00.000Z',
      source: { by: 'bot', userId: 'ana', sessionId: 's2' },
    }),
    guide('plan', {
      createdAt: '2026-12-20T12:00:00.000Z',
      kind: 'plan',
    }),
  ]

  assert.equal(newestWalkthrough(items, 's1')?.id, 'newest')
  assert.equal(newestWalkthrough(items, 's2')?.id, 'other-session')
  assert.equal(newestWalkthrough(items, 'missing'), undefined)
  assert.equal(newestWalkthrough([], 's1'), undefined)
})

test('when created at the same time, the latest update picks the guide', () => {
  const items = [
    guide('first', { updatedAt: '2026-12-19T12:00:00.000Z' }),
    guide('updated', { updatedAt: '2026-12-20T12:00:00.000Z' }),
  ]

  assert.equal(newestWalkthrough(items, 's1')?.id, 'updated')
})

test('a conversation can use deliverables only in its project and not on the built-in AI', () => {
  const inProject = { mexericaProjectId: 'p1', agentRuntime: 'claude-code' }

  assert.equal(conversationCanAskDeliverables(inProject, 'p1'), true)
  assert.equal(conversationCanAskDeliverables({ agentRuntime: 'codex' }, 'p1'), false)
  assert.equal(
    conversationCanAskDeliverables({ ...inProject, mexericaProjectId: 'p2' }, 'p1'),
    false,
  )
  assert.equal(
    conversationCanAskDeliverables({ ...inProject, agentRuntime: 'mexerica-engine' }, 'p1'),
    false,
  )
  assert.equal(conversationCanAskDeliverables({ ...inProject, kind: 'channel' }, 'p1'), false)
  assert.equal(conversationCanAskDeliverables({ mexericaProjectId: 'p1' }, 'p1'), false)
  assert.equal(conversationCanAskDeliverables(null, 'p1'), false)
  assert.equal(conversationCanAskDeliverables(undefined, 'p1'), false)
})
