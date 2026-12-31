import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  attentionDetail,
  attentionHeadline,
  attentionOpenLabel,
  dismissAttention,
  readDismissed,
  visibleAttention,
} from './attention.ts'
import { bergaRequest, parseAttention } from './contract.ts'

import type { BergaAttentionItem } from './contract.ts'

const team = '64b7f0c2a1b2c3d4e5f60718'
const item = (key: string, extra: Partial<BergaAttentionItem> = {}): BergaAttentionItem => ({
  key,
  kind: 'task_failed',
  title: 'Conferir contrato',
  at: '2026-12-12T10:00:00Z',
  ...extra,
})

test('the attention list is read from its own route', () => {
  assert.deepEqual(bergaRequest(team, { kind: 'attention' }), {
    method: 'GET',
    path: `/teams/${team}/berga/attention`,
  })
})

test('the attention list keeps contract fields only and drops what cannot be shown', () => {
  const items = parseAttention({
    items: [
      {
        key: 'step:r1:0',
        kind: 'task_failed',
        title: 'Etapa',
        detail: 'Why',
        reasonCode: 'stalled_after_retry',
        sessionId: 's1',
        at: 'x',
        extra: 1,
      },
      { key: 'step:r1:1', kind: 'step_blocked', title: 'Bloqueada', at: 'x' },
      { key: 'routine:t1:2', kind: 'routine_paused', title: 'Resumo', reasonCode: 'bogus' },
      { key: 'no-kind', title: 'x' },
      { kind: 'task_failed', title: 'no key' },
      { key: 'no-title', kind: 'task_failed' },
    ],
  })

  assert.deepEqual(items, [
    {
      key: 'step:r1:0',
      kind: 'task_failed',
      title: 'Etapa',
      detail: 'Why',
      reasonCode: 'stalled_after_retry',
      sessionId: 's1',
      at: 'x',
    },
    { key: 'step:r1:1', kind: 'step_blocked', title: 'Bloqueada', at: 'x' },
    { key: 'routine:t1:2', kind: 'routine_paused', title: 'Resumo', at: '' },
  ])
  assert.throws(() => parseAttention(null))
})

test('the attention list accepts a workflow waiting item and still drops unknown kinds', () => {
  const projectId = '00000000-0000-4000-8000-000000000001'
  const runId = 'a'.repeat(24)
  const items = parseAttention({
    items: [
      {
        key: `workflow:${runId}:1:2`,
        kind: 'workflow_waiting',
        title: 'Corrigir PR',
        detail: 'Aprovar o deploy?',
        sessionId: 'bot-chat',
        projectId,
        runId,
        at: '2026-12-20T12:00:00Z',
      },
      { key: 'workflow:no-ids', kind: 'workflow_waiting', title: 'Sem ids', at: 'x' },
      {
        key: 'workflow:bad-project',
        kind: 'workflow_waiting',
        title: 'Projeto inválido',
        projectId: 'x',
        runId,
        at: 'x',
      },
      {
        key: 'workflow:bad-run',
        kind: 'workflow_waiting',
        title: 'Run inválida',
        projectId,
        runId: 'x',
        at: 'x',
      },
      { key: 'future:1', kind: 'future_kind', title: 'Desconhecido', at: 'x' },
    ],
  })

  assert.deepEqual(items, [
    {
      key: `workflow:${runId}:1:2`,
      kind: 'workflow_waiting',
      title: 'Corrigir PR',
      detail: 'Aprovar o deploy?',
      sessionId: 'bot-chat',
      projectId,
      runId,
      at: '2026-12-20T12:00:00Z',
    },
  ])
  assert.equal(
    attentionHeadline({ kind: 'workflow_waiting', title: 'Corrigir PR' }),
    'Waiting for your approval: Corrigir PR',
  )
  assert.equal(attentionOpenLabel('workflow_waiting'), 'Open workflow')
})

test('a repair keeps its own kind, so an app that cannot open its card drops it', () => {
  const projectId = '00000000-0000-4000-8000-000000000001'
  const runId = 'a'.repeat(24)
  const raw = {
    key: `workflow:${runId}:1:0:awaiting:3`,
    kind: 'workflow_repair',
    title: 'Automação parada',
    detail: 'Resumo',
    projectId,
    runId,
    at: '2026-12-20T12:00:00Z',
  }

  assert.deepEqual(parseAttention({ items: [raw, { ...raw, runId: 'x' }] }), [raw])
  assert.equal(
    attentionHeadline({ kind: 'workflow_repair', title: 'Automação parada' }),
    'Waiting for your approval: Automação parada',
  )
  assert.equal(attentionOpenLabel('workflow_repair'), 'Open workflow')
})

test('a page check exposes only its stable key and deadline, with a way back to My pages', () => {
  const input = {
    kind: 'page_check',
    key: 'page-check:opaque:14',
    checkDay: 14,
    at: '2026-12-20T12:00:00Z',
    title: 'private title',
    detail: 'private result',
  }
  const parsed = parseAttention({ items: [input, { ...input, checkDay: 15 }] })

  assert.deepEqual(parsed, [
    { kind: 'page_check', key: input.key, checkDay: 14, at: input.at, title: 'Page checks' },
  ])
  assert.equal(attentionHeadline(parsed[0]!), 'Page checks · Check after 14 days')
  assert.equal(attentionOpenLabel('page_check'), 'My pages')
})

test('an item names its case, its button and, when the app knows the reason, says it itself', () => {
  assert.equal(attentionHeadline(item('a')), 'Job failed: Conferir contrato')
  assert.equal(
    attentionHeadline(item('b', { kind: 'routine_paused', title: 'Resumo' })),
    'Automation paused: Resumo',
  )
  assert.equal(attentionOpenLabel('task_failed'), 'Open job')
  assert.equal(attentionOpenLabel('step_blocked'), 'Open job')
  assert.equal(attentionOpenLabel('routine_paused'), 'Open automation')
  assert.equal(
    attentionHeadline(item('c', { kind: 'step_blocked', title: 'Conferir' })),
    'Step blocked: Conferir',
  )
  assert.equal(attentionDetail({ detail: 'Server text' }), 'Server text')
  assert.equal(
    attentionDetail({ detail: 'Server text', reasonCode: 'stalled_after_retry' }),
    'The step stopped twice without a result, even after one automatic retry.',
  )
})

test('what is set aside stays aside on this device, per person and team, and a new round shows again', () => {
  const store = new Map<string, string>()

  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
  })
  const items = [item('routine:t1:2', { kind: 'routine_paused' }), item('task:s1:r1')]

  assert.deepEqual(readDismissed('me', team), [])
  assert.deepEqual(dismissAttention('me', team, 'task:s1:r1'), ['task:s1:r1'])
  assert.deepEqual(dismissAttention('me', team, 'task:s1:r1'), ['task:s1:r1'])
  assert.deepEqual(readDismissed('me', team), ['task:s1:r1'])
  assert.deepEqual(readDismissed('you', team), [])
  assert.deepEqual(
    visibleAttention(items, readDismissed('me', team)).map((entry) => entry.key),
    ['routine:t1:2'],
  )
  // Paused again: the server's revision moved, so the key is new.
  assert.equal(visibleAttention([item('routine:t1:3')], ['routine:t1:2']).length, 1)
  store.set(`mexerica.attention.dismissed.me.${team}`, 'not json')
  assert.deepEqual(readDismissed('me', team), [])
  Reflect.deleteProperty(globalThis, 'localStorage')
  Reflect.deleteProperty(globalThis, 'window')
})
