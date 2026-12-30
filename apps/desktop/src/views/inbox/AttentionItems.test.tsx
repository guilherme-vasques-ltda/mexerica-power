import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BergaAttentionItem, BergaOperation } from '../../mexerica/berga/contract'
import type { ProjectOperation, ProjectResponse } from '../../mexerica/projects/contract'
import type { WorkflowsOperation } from '../../mexerica/projects-area/workflows/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const teamId = 'team-a'
const projectId = '00000000-0000-4000-8000-000000000001'
const owner = 'owner'
const runId = 'c'.repeat(24)
const at = '2026-12-20T12:00:00Z'
const openedHrefs: string[] = []
const ops: WorkflowsOperation[] = []
const bergaOps: BergaOperation[] = []
const run = {
  id: runId,
  projectId,
  workflowId: 'b'.repeat(24),
  status: 'completed',
  stageIndex: 1,
  attempt: 0,
  input: null,
  lastOutput: null,
  lastVerdict: null,
  tokens: 0,
  reason: null,
  queuedAt: at,
  stageStartedAt: at,
  stageDeadlineAt: null,
  endedAt: at,
  createdAt: at,
  updatedAt: at,
}

Object.assign(dom, {
  api: {
    mexericaBerga: (_team: string, op: BergaOperation) => {
      bergaOps.push(op)

      return Promise.resolve({ ok: true, value: { ok: true, accepted: true } })
    },
    mexericaProjects: async (_team: string, raw: ProjectOperation): Promise<ProjectResponse> => {
      ops.push(raw as WorkflowsOperation)

      return { ok: true, value: run }
    },
  },
})
mock.module('../../hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ id: owner }),
}))
mock.module('../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => openedHrefs.push(href),
}))

const { AttentionItems } = await import('./AttentionItems')
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { parseAttention } = await import('../../mexerica/berga/parse-attention')
const { bergaKeys } = await import('../../mexerica/berga/queries')
const { workflowKeys } = await import('../../mexerica/projects-area/workflows/queries')

const failed: BergaAttentionItem = {
  key: 'step:r1:0',
  kind: 'task_failed',
  title: 'Conferir contrato',
  reasonCode: 'stalled_after_retry',
  sessionId: 'task-1',
  at: 'x',
}
const paused: BergaAttentionItem = {
  key: 'routine:t1:2',
  kind: 'routine_paused',
  title: 'Resumo diário',
  detail: 'The connection it uses was removed.',
  sessionId: 'bot-chat',
  at: 'x',
}

test('a failed Task and a paused automation wait in the Inbox, each with the button to its case', async () => {
  const opened: string[] = []
  const dismissed: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as Element)

  await act(async () =>
    root.render(
      createElement(AttentionItems, {
        teamId,
        items: [
          failed,
          paused,
          { ...paused, key: 'routine:t2:1', title: 'Sem conversa', sessionId: undefined },
        ],
        onOpen: (sessionId: string) => opened.push(sessionId),
        onDismiss: (item: BergaAttentionItem) => dismissed.push(item.key),
      }),
    ),
  )
  const text = container.textContent ?? ''

  assert.match(text, /Job failed: Conferir contrato/)
  assert.match(text, /The step stopped twice without a result, even after one automatic retry\./)
  assert.match(text, /Automation paused: Resumo diário/)
  assert.match(text, /The connection it uses was removed\./)
  const buttons = [...container.querySelectorAll('button')]
  const label = (name: string) => buttons.filter((node) => node.textContent === name)

  assert.equal(label('Open job').length, 1)
  assert.equal(label('Open automation').length, 1, 'no button for a case with no conversation')
  assert.equal(label('Dismiss').length, 3)
  await act(async () => label('Open job')[0].click())
  await act(async () => label('Open automation')[0].click())
  await act(async () => label('Dismiss')[1].click())
  assert.deepEqual(opened, ['task-1', 'bot-chat'])
  assert.deepEqual(dismissed, ['routine:t1:2'])
  await act(async () =>
    root.render(
      createElement(AttentionItems, {
        teamId,
        items: [],
        onOpen: () => void 0,
        onDismiss: () => void 0,
      }),
    ),
  )
  assert.equal(container.textContent, '')
  await act(async () => root.unmount())
})

test('a workflow waiting for approval can be approved or opened from the Inbox', async () => {
  const item: BergaAttentionItem = {
    key: `workflow:${runId}:1:2`,
    kind: 'workflow_waiting',
    title: 'Corrigir PR',
    detail: 'Aprovar o deploy?',
    sessionId: 'bot-chat',
    projectId,
    runId,
    at,
  }

  queryClient.clear()
  queryClient.setQueryData(bergaKeys.attention(teamId, owner), [item])
  queryClient.setQueryData(workflowKeys.list(teamId, owner, projectId), {
    workflows: [],
    runs: [],
  })
  const dismissed: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as Element)

  await act(async () =>
    root.render(
      createElement(AttentionItems, {
        teamId,
        items: [item],
        onOpen: () => void 0,
        onDismiss: (entry: BergaAttentionItem) => dismissed.push(entry.key),
      }),
    ),
  )
  const text = container.textContent ?? ''

  assert.match(text, /Waiting for your approval: Corrigir PR/)
  assert.match(text, /Aprovar o deploy\?/)
  const icon = container.querySelector('svg')

  assert.ok(icon?.getAttribute('class')?.includes('text-status-attention'))
  const buttons = [...container.querySelectorAll('button')]
  const label = (name: string) => buttons.find((node) => node.textContent === name)

  await act(async () => label('Approve')?.click())
  for (let attempt = 0; attempt < 100 && ops.length === 0; attempt += 1)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  assert.deepEqual(ops, [{ kind: 'decideWorkflowRun', projectId, runId, decision: 'approve' }])
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const attention = queryClient.getQueryState(bergaKeys.attention(teamId, owner))
    const workflows = queryClient.getQueryState(workflowKeys.list(teamId, owner, projectId))

    if (attention?.isInvalidated && workflows?.isInvalidated) break
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  assert.equal(queryClient.getQueryState(bergaKeys.attention(teamId, owner))?.isInvalidated, true)
  assert.equal(
    queryClient.getQueryState(workflowKeys.list(teamId, owner, projectId))?.isInvalidated,
    true,
  )
  await act(async () => label('Open workflow')?.click())
  assert.equal(openedHrefs.length, 1)
  assert.match(
    openedHrefs[0] ?? '',
    new RegExp(`/teams/${teamId}/projects/${projectId}/workflows$`),
  )
  await act(async () => label('Dismiss')?.click())
  assert.deepEqual(dismissed, [item.key])
  await act(async () => root.unmount())
})

test('automatic checks paused over unread notices say why and lead to the Control tower', async () => {
  openedHrefs.length = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as Element)

  await act(async () =>
    root.render(
      createElement(AttentionItems, {
        teamId,
        items: [
          {
            key: 'autopilot:x',
            kind: 'autopilot_paused',
            title: 'Automatic checks',
            unread: 5,
            at,
          },
        ],
        onOpen: () => assert.fail('there is no conversation to open'),
        onDismiss: () => void 0,
      }),
    ),
  )
  assert.match(container.textContent ?? '', /Automatic checks are paused\./)
  assert.match(container.textContent ?? '', /Unread notices: 5/)
  const open = [...container.querySelectorAll('button')].find(
    (node) => node.textContent === 'Open Control tower',
  )

  assert.ok(open)
  await act(async () => open.click())
  assert.deepEqual(openedHrefs, [`/teams/${teamId}/berga`])
  await act(async () => root.unmount())
})

test('a workflow whose step failed is opened from the Inbox to choose how to go on', async () => {
  openedHrefs.length = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as Element)
  const item = {
    key: `workflow-failed:${runId}:${at}`,
    kind: 'workflow_failed' as const,
    title: 'Corrigir PR',
    detail: 'Publicar',
    projectId,
    runId,
    at,
  }

  assert.deepEqual(parseAttention({ items: [item] }), [item])
  await act(async () =>
    root.render(
      createElement(AttentionItems, {
        teamId,
        items: [item],
        onOpen: () => assert.fail('the choice is on the workflow'),
        onDismiss: () => void 0,
      }),
    ),
  )
  assert.match(container.textContent ?? '', /A step failed, choose how to go on: Corrigir PR/)
  const labels = [...container.querySelectorAll('button')].map((node) => node.textContent)

  assert.deepEqual(labels, ['Open workflow', 'Dismiss'])
  await act(async () => container.querySelector('button')?.click())
  assert.match(openedHrefs[0] ?? '', /\/workflows$/)
  await act(async () => root.unmount())
})

test('a repair is opened from the Inbox, never approved there', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as Element)

  await act(async () =>
    root.render(
      createElement(AttentionItems, {
        teamId,
        items: [
          {
            key: `workflow:${runId}:0:0:awaiting:3`,
            kind: 'workflow_repair',
            title: 'Automação parada',
            projectId,
            runId,
            at,
          },
        ],
        onOpen: () => void 0,
        onDismiss: () => void 0,
      }),
    ),
  )
  assert.deepEqual(
    [...container.querySelectorAll('button')].map((node) => node.textContent),
    ['Open workflow', 'Dismiss'],
  )
  await act(async () => root.unmount())
})

test('the monthly question shows the period, answers from the Inbox and refreshes the list', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as Element)
  const item: BergaAttentionItem = {
    key: `autopilot-review:${at}`,
    kind: 'autopilot_review',
    title: 'Automatic checks',
    scans: 182,
    opened: 0,
    at,
  }
  const settle = async (done: () => boolean) => {
    for (let attempt = 0; attempt < 100 && !done(); attempt += 1)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }

  await act(async () =>
    root.render(
      createElement(AttentionItems, {
        teamId,
        items: [item],
        onOpen: () => assert.fail('there is no conversation to open'),
        onDismiss: () => void 0,
      }),
    ),
  )
  assert.match(container.textContent ?? '', /Keep or pause automatic checks\?/)
  assert.match(container.textContent ?? '', /Checks: 182\. Notices opened: 0\./)
  const button = (name: string) =>
    [...container.querySelectorAll('button')].find((node) => node.textContent === name)

  for (const [name, decision] of [
    ['Keep', 'keep'],
    ['Pause', 'pause'],
  ]) {
    bergaOps.length = 0
    queryClient.setQueryData(bergaKeys.attention(teamId, owner), [item])
    await act(async () => button(name)?.click())
    await settle(
      () => queryClient.getQueryState(bergaKeys.attention(teamId, owner))?.isInvalidated === true,
    )
    assert.deepEqual(bergaOps, [{ kind: 'autopilotReview', askedAt: at, decision }])
    assert.equal(queryClient.getQueryState(bergaKeys.attention(teamId, owner))?.isInvalidated, true)
    await settle(() => button(name)?.disabled === false)
  }
  await act(async () => root.unmount())
})

test('a routine offers a single explicit choice after reconnect, and the check state only offers waiting', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as Element)
  const item = {
    key: 'routine-reconnect',
    kind: 'routine_reconnect' as const,
    title: 'Internal report',
    at,
    routineId: 'a'.repeat(24),
    recoveryId: '00000000-0000-4000-8000-000000000001',
  }
  const show = (routineReconnect: 'waiting' | 'ready' | 'check') =>
    act(async () =>
      root.render(
        createElement(AttentionItems, {
          teamId,
          items: parseAttention({ items: [{ ...item, routineReconnect }] }),
          onOpen: () => assert.fail('this item has no open action'),
          onDismiss: () => assert.fail('wait is a decision on the server'),
        }),
      ),
    )
  const choices = () => [...container.querySelectorAll('button')]
  const click = (name: string) =>
    act(async () =>
      choices()
        .find((b) => b.textContent === name)!
        .click(),
    )

  bergaOps.length = 0
  await show('waiting')
  assert.equal(choices().length, 0)
  assert.match(container.textContent!, /Waiting for the account to reconnect/)
  await show('ready')
  assert.deepEqual(
    choices().map((b) => b.textContent),
    ['Run once', 'Wait for the next run'],
  )
  assert.deepEqual(bergaOps, [])
  await click('Run once')
  assert.deepEqual(bergaOps, [
    { kind: 'routineReconnect', id: item.routineId, recoveryId: item.recoveryId, choice: 'run' },
  ])
  await show('check')
  assert.deepEqual(
    choices().map((b) => b.textContent),
    ['Wait for the next run'],
  )
  await click('Wait for the next run')
  assert.deepEqual(bergaOps[1], {
    kind: 'routineReconnect',
    id: item.routineId,
    recoveryId: item.recoveryId,
    choice: 'wait',
  })
  await act(async () => root.unmount())
})
