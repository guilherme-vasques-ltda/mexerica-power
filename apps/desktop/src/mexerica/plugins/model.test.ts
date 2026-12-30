// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  isRawId,
  stepLabel,
  targetText,
  editableSteps,
  eligibleDestinations,
  safePluginLink,
  validSteps,
  planServices,
  planStatus,
  pinnedPlan,
  canViewProject,
  foreignLinks,
} from './model.ts'
import { pluginRequest } from './request.ts'

import type { Destination, Plan, PluginOp } from './contract.ts'

const destination: Destination = {
  id: 'dest',
  name: 'Checkout',
  target: { provider: 'capy', project: 'p' },
  detail: 'Private project',
  grants: { bot: 'approve' },
  actions: [],
}
const plan: Plan = {
  id: 'plan',
  revision: '1',
  sessionId: 'private',
  botId: 'bot',
  project: 'Checkout',
  state: 'draft',
  createdAt: '2026-12-13',
  steps: [
    { destination: 'local', prompt: 'Fix it', result: false, label: 'Mexerica', status: 'draft' },
  ],
}

test('only approve access on exactly the mapped project is offered', () => {
  assert.deepEqual(
    eligibleDestinations(
      [
        destination,
        { ...destination, id: 'status', grants: { bot: 'status' } },
        { ...destination, id: 'other', name: 'Site' },
        { ...destination, id: 'other-bot', grants: { other: 'approve' } },
      ],
      plan,
    ),
    [destination],
  )
  assert.equal(validSteps(editableSteps(plan), [], plan), true)
  assert.equal(validSteps([{ destination: 'dest', prompt: 'Fix', result: false }], [], plan), false)
})
test('dependencies must point backward and an empty prompt cannot be approved', () => {
  assert.equal(
    validSteps([{ destination: 'local', prompt: 'Fix', result: false, after: 0 }], [], plan),
    false,
  )
  assert.equal(validSteps([{ destination: 'local', prompt: ' ', result: false }], [], plan), false)
  assert.equal(
    validSteps(
      [...editableSteps(plan), { destination: 'dest', prompt: 'Review', result: true, after: 0 }],
      [destination],
      plan,
    ),
    true,
  )
})
test('result links reject executable schemes and credentials', () => {
  for (const link of [
    // eslint-disable-next-line no-script-url -- hostile URL fixture, never executed
    'javascript:alert(1)',
    'file:///tmp/task',
    'http://example.com',
    'https://secret@example.com',
  ])
    assert.equal(safePluginLink(link), undefined)
  assert.equal(
    safePluginLink('https://github.com/org/repo/pull/2'),
    'https://github.com/org/repo/pull/2',
  )
})
test('IPC creates only scoped POST paths and strips unrecognized fields', () => {
  assert.deepEqual(pluginRequest('team', { kind: 'list', sessionId: 'private' }), {
    method: 'POST',
    path: '/mexerica-plugins/team?services=capy,devin,cursor,paradev,t3,cloudroom',
    body: { kind: 'list', sessionId: 'private' },
  })
  assert.throws(() => pluginRequest('../team', { kind: 'list' }))
  assert.throws(() => pluginRequest('team', { kind: 'deleteAll' } as unknown as PluginOp))
  assert.deepEqual(
    pluginRequest('team', { kind: 'list', token: 'secret' } as unknown as PluginOp).body,
    { kind: 'list' },
  )
})
test('IPC carries the captain chat as text, one page direction and the send key only', () => {
  assert.deepEqual(
    pluginRequest('team', {
      kind: 'captainSend',
      id: 'conn',
      captain: 'captain_1',
      text: 'Go on',
      clientKey: 'key-0123456789abcdef',
      files: ['/etc/passwd'],
    } as unknown as PluginOp).body,
    {
      kind: 'captainSend',
      id: 'conn',
      captain: 'captain_1',
      text: 'Go on',
      clientKey: 'key-0123456789abcdef',
    },
  )
  assert.deepEqual(
    pluginRequest('team', { kind: 'captainMessages', id: 'conn', captain: 'c', before: 'x1' }).body,
    { kind: 'captainMessages', id: 'conn', captain: 'c', before: 'x1' },
  )
  for (const bad of [
    { kind: 'captainMessages', id: 'conn', captain: 'c', before: 'a', after: 'b' },
    { kind: 'captainSend', id: 'conn', captain: '../x', text: 'hi', clientKey: 'k' },
    { kind: 'captainSend', id: 'conn', captain: 'c', text: 'x'.repeat(4001), clientKey: 'k' },
    { kind: 'captainStop', id: 'conn', captain: 'c/../d' },
  ])
    assert.throws(() => pluginRequest('team', bad as unknown as PluginOp))
})
test('T3 pasted tokens never cross to the server; OAuth owns the token', () => {
  assert.equal(
    pluginRequest('team', {
      kind: 'connect',
      name: 'Checkout',
      target: { provider: 't3', project: 'p', endpoint: 'https://workspace.t3coderelay.com/mcp' },
      token: 'injected-token',
      grants: {},
    }).body.token,
    '',
  )
})
test('IPC rejects invalid grants, nonboolean result and oversized or cyclic plans', () => {
  assert.throws(() =>
    pluginRequest('team', {
      kind: 'access',
      id: 'dest',
      grants: { bot: 'admin' },
    } as unknown as PluginOp),
  )
  const revise = { kind: 'revise', id: 'plan', revision: '1', steps: editableSteps(plan) } as const

  assert.throws(() =>
    pluginRequest('team', { ...revise, steps: Array.from({ length: 7 }, () => revise.steps[0]!) }),
  )
  for (const patch of [{ result: 'true' }, { prompt: 'x'.repeat(8001) }, { after: 0 }])
    assert.throws(() =>
      pluginRequest('team', {
        ...revise,
        steps: [{ ...revise.steps[0], ...patch }],
      } as unknown as PluginOp),
    )
})

test('receipt revisions keep the follow-up editor key stable; drafts remount for review', async () => {
  const { planCardKey } = await import('./model.ts')

  assert.notEqual(planCardKey(plan), planCardKey({ ...plan, revision: 'r2' }))
  for (const state of ['active', 'closed', 'cancelled'] as const)
    assert.equal(planCardKey({ ...plan, state }), planCardKey({ ...plan, state, revision: 'r2' }))
})
test('chat shows all open plans plus only the newest closed plan until history is expanded', async () => {
  const { visiblePlans } = await import('./model.ts')
  const plans: Plan[] = [
    { ...plan, id: 'old', state: 'closed', createdAt: '2026-12-01' },
    { ...plan, id: 'active', state: 'active', createdAt: '2026-12-02' },
    { ...plan, id: 'draft', createdAt: '2026-12-03' },
    { ...plan, id: 'recent', state: 'closed', createdAt: '2026-12-04' },
  ]

  assert.deepEqual(
    visiblePlans(plans, false).map((item) => item.id),
    ['recent', 'draft', 'active'],
  )
  assert.equal(visiblePlans(plans, true).length, 4)
})
test('a closed plan nobody could confirm comes back to the screen until the person answers', async () => {
  const { visiblePlans } = await import('./model.ts')
  const doubt = { ...plan.steps[0]!, status: 'unknown' as const }
  const older: Plan = { ...plan, id: 'older', state: 'closed', createdAt: '2026-12-01' }
  const shown = (step: typeof doubt & { ask?: true }) =>
    visiblePlans(
      [
        { ...older, steps: [step] },
        { ...older, id: 'newest', createdAt: '2026-12-04' },
      ],
      false,
    ).map((item) => item.id)

  assert.deepEqual(shown({ ...doubt, ask: true }), ['newest', 'older'])
  assert.deepEqual(shown(doubt), ['newest'])
  assert.equal(pinnedPlan({ ...older, steps: [{ ...doubt, ask: true }] }), true)
})

test('the review identifies the selected project, account and execution context', () => {
  assert.equal(targetText({ provider: 'capy', project: 'p', captain: 'c' }), 'p · c')
  assert.equal(
    targetText({ provider: 'paradev', project: 'p', host: 'h', agent: 'a', branch: 'b' }),
    'p · h · a · b',
  )
  assert.equal(
    targetText({ provider: 'devin', project: 'x/y', organization: 'org-x' }),
    'x/y · org-x',
  )
  assert.equal(
    targetText({ provider: 't3', project: 'p', endpoint: 'https://demo.t3coderelay.com/mcp' }),
    'p · https://demo.t3coderelay.com/mcp',
  )
})

test('a plan shows its most urgent step, service names and whether it stays pinned', () => {
  const step = (status: Plan['steps'][number]['status'], label = 'capy · project_1') => ({
    destination: 'dest',
    prompt: 'p',
    result: false,
    status,
    label,
  })
  const active: Plan = {
    ...plan,
    state: 'active',
    steps: [step('completed'), step('running', 'devin · org-1 · a/b'), step('failed', 'x')],
  }

  const queued: Plan['steps'][number] = {
    ...step('running', 't3'),
    remote: { id: 'thread-1', runId: 'run-2', status: 'running', remoteQueued: true },
  }

  assert.equal(planStatus({ ...active, steps: [step('completed'), queued] }), 'queued')
  assert.equal(planStatus({ ...active, steps: [step('running'), queued] }), 'running')
  assert.equal(planStatus(active), 'failed')
  assert.equal(planStatus({ ...active, steps: [step('completed'), step('waiting')] }), 'waiting')
  assert.equal(planStatus({ ...active, state: 'closed', steps: [step('completed')] }), 'completed')
  assert.equal(planStatus({ ...active, state: 'cancelled' }), 'cancelled')
  assert.equal(
    planServices({
      ...active,
      steps: [...active.steps, { ...step('queued'), destination: 'local', label: 'Mexerica' }],
    }),
    'Capy, Devin, Mexerica',
  )
  assert.equal(pinnedPlan(plan), true)
  assert.equal(pinnedPlan(active), false)
})

test('the project view needs a server that announces it and a service that has it', () => {
  const capy = { ...destination, target: { provider: 'capy' as const, project: 'p' } }
  const devin = { ...destination, target: { provider: 'devin' as const, project: 'o/r' } }

  assert.equal(canViewProject({}, capy), false)
  assert.equal(canViewProject({ features: ['overview'], overviewProviders: ['capy'] }, capy), true)
  assert.equal(
    canViewProject({ features: ['overview'], overviewProviders: ['capy'] }, devin),
    false,
  )
  assert.deepEqual(pluginRequest('team', { kind: 'overview', id: 'dest', bots: ['bot'] }).body, {
    kind: 'overview',
    id: 'dest',
    bots: ['bot'],
  })
  assert.throws(() =>
    pluginRequest('team', { kind: 'overview', id: 'dest', bots: ['bad id!'] } as PluginOp),
  )
})

test('the person’s own reads and the project link cross IPC with checked ids only', () => {
  assert.deepEqual(pluginRequest('team', { kind: 'projectOverview', id: 'dest' }).body, {
    kind: 'projectOverview',
    id: 'dest',
  })
  assert.deepEqual(
    pluginRequest('team', { kind: 'projectThread', id: 'dest', thread: 'thread_1' }).body,
    { kind: 'projectThread', id: 'dest', thread: 'thread_1' },
  )
  assert.deepEqual(
    pluginRequest('team', { kind: 'linkProject', id: 'dest', projectId: null }).body,
    { kind: 'linkProject', id: 'dest', projectId: null },
  )
  assert.throws(() =>
    pluginRequest('team', { kind: 'projectThread', id: 'dest', thread: '../x' } as PluginOp),
  )
})

test('links outside GitHub in a card are pointed out', () => {
  assert.deepEqual(
    foreignLinks(
      'See https://github.com/o/r/pull/1, send to https://evil.test/x and http://github.com/o/r or https://me@github.com/o/r',
    ),
    ['https://evil.test/x', 'http://github.com/o/r', 'https://me@github.com/o/r'],
  )
  assert.deepEqual(
    foreignLinks('Send it to evil.example/drop or 10.0.0.5:8080/x, not apps/desktop'),
    ['evil.example/drop', '10.0.0.5:8080/x'],
  )
  assert.deepEqual(foreignLinks('Open github.com/o/r/pull/1'), ['github.com/o/r/pull/1'])
})

test("a service's own ids are never shown, its name is", () => {
  assert.equal(isRawId('project_01M8SFXHE5MBWYBZH4NJN021XY'), true)
  assert.equal(isRawId('pomar/checkout'), false)
  assert.equal(
    targetText({
      provider: 'capy',
      project: 'project_01M8SFXHE5MBWYBZH4NJN021XY',
      captain: 'atlas',
    }),
    'atlas',
  )
  assert.equal(stepLabel('capy · project_01M8SFXHE5MBWYBZH4NJN021XY'), 'Capy')
  assert.equal(stepLabel('devin · pomar/checkout'), 'Devin · pomar/checkout')
  assert.equal(stepLabel('Mexerica'), 'Mexerica')
})
