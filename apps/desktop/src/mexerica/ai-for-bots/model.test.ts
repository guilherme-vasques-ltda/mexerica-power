import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { LocalRuntimeState } from '../../api/device-types.ts'
import type { LocalEngine } from '../engine/contract.ts'
import type { EngineUpdatesState } from '../engine-updates/contract.ts'

Object.assign(globalThis, { window: { addEventListener() {} } })
const { nowStatus, programRows } = await import('./model.ts')

const cardName = (card: string) => (card === 'mexerica' ? 'Mexerica AI' : card)
const profile = (card: LocalEngine['profiles'][number]['card'], ready = true) =>
  ({
    instanceId: `id-${card}`,
    primary: true,
    label: cardName(card),
    card,
    model: 'm',
    kind: card === 'mexerica' ? 'managed' : 'card',
    ready,
    runtimeId: `rt-${card}`,
  }) as const
const offer = (profiles: LocalEngine['profiles']) => ({
  data: { build: '1.8.0', profiles },
  isLoading: false,
  isError: false,
})

test('Mexerica AI in the engine that comes with the app reads as working', () => {
  const status = nowStatus({
    engineEnabled: true,
    offer: offer([profile('openrouter'), profile('mexerica')]),
    links: [],
    cardName,
  })

  assert.deepEqual(status, { kind: 'mexerica' })
})

test('with the engine and nothing turned on yet, Mexerica AI is offered as included', () => {
  assert.deepEqual(nowStatus({ engineEnabled: true, offer: offer([]), links: [], cardName }), {
    kind: 'included',
  })
})

test('an own account in the engine is named', () => {
  assert.deepEqual(
    nowStatus({ engineEnabled: true, offer: offer([profile('maritaca')]), links: [], cardName }),
    { kind: 'own', name: 'maritaca' },
  )
})

test('an engine that does not answer reads as unavailable, a pending one as checking', () => {
  const base = { engineEnabled: true, links: [], cardName }

  assert.equal(
    nowStatus({ ...base, offer: { data: null, isLoading: false, isError: true } }).kind,
    'unavailable',
  )
  assert.equal(
    nowStatus({ ...base, offer: { data: undefined, isLoading: true, isError: false } }).kind,
    'checking',
  )
})

test('without the engine, a connected card names the AI and none asks to choose', () => {
  const none = { data: null, isLoading: false, isError: false }
  const link = { instanceId: 'x', runtimeId: 'rt', card: 'glm' as const }

  assert.deepEqual(nowStatus({ engineEnabled: false, offer: none, links: [link], cardName }), {
    kind: 'own',
    name: 'glm',
  })
  assert.deepEqual(nowStatus({ engineEnabled: false, offer: none, links: [], cardName }), {
    kind: 'choose',
  })
})

const engines = (list: EngineUpdatesState['engines']): EngineUpdatesState => ({
  enabled: true,
  checking: false,
  scanning: false,
  engines: list,
})

function local(agents: Record<string, Partial<LocalRuntimeState['agents'][string]>>) {
  return { agents } as unknown as LocalRuntimeState
}

test('programs come from what the runtime reads now, in plain states', () => {
  const rows = programRows(
    local({
      'claude-code': {
        adopted: false,
        cli: { installed: true, path: '/x/claude', version: '2.4.1', loggedIn: true },
      },
      codex: {
        adopted: false,
        cli: { installed: true, path: '/x/codex', version: '0.98.0', loggedIn: false },
      },
      opencode: {
        adopted: false,
        cli: { installed: true, path: '/x/opencode', version: '1.21.3', loggedIn: true },
      },
      grok: { adopted: true, cli: { installed: true, path: '/x/grok', loggedIn: true } },
      pi: { adopted: false, cli: { installed: false } },
      custom: { adopted: false, cli: { installed: true, path: '/x/acp', loggedIn: null } },
    }),
    engines([]),
  )

  assert.deepEqual(rows, [
    { provider: 'claude-code', version: '2.4.1', state: 'ready', use: 'adopt' },
    { provider: 'codex', version: '0.98.0', state: 'signed-out', use: 'add' },
    { provider: 'grok', state: 'in-use' },
    { provider: 'opencode', version: '1.21.3', state: 'ready', use: 'add' },
  ])
})

test('a program only the updates found still shows, with its update state', () => {
  const rows = programRows(
    null,
    engines([
      { provider: 'opencode', name: 'OpenCode', version: '2.5.1', status: 'failed' },
      { provider: 'codex', name: 'Codex', status: 'manual' },
    ]),
  )

  assert.deepEqual(rows, [
    { provider: 'codex', state: 'installed', update: 'manual', use: 'add' },
    { provider: 'opencode', version: '2.5.1', state: 'installed', update: 'failed', use: 'add' },
  ])
})

test('nothing found anywhere is an empty list', () => {
  assert.deepEqual(programRows(local({}), engines([])), [])
})
