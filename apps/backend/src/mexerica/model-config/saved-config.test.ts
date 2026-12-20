import { expect, test } from 'bun:test'

import { localRuntimeOffline, withSavedConfig } from './saved-config'

import type {
  SessionConfigOption,
  SessionConfigState,
} from '@/lib/claude-code-preview/session-config-options'

const reported: SessionConfigOption[] = [
  {
    id: 'model',
    name: 'Model',
    kind: 'model',
    currentValue: 'astra',
    options: [
      { value: 'astra', name: 'OpenAI/Astra' },
      { value: 'sol', name: 'OpenAI/Sol' },
    ],
  },
  {
    id: 'effort',
    name: 'Effort',
    kind: 'effort',
    currentValue: 'medium',
    options: [
      { value: 'medium', name: 'Medium' },
      { value: 'high', name: 'High' },
    ],
  },
]
const empty: SessionConfigState = { status: 'ready', options: [], reason: 'unreported' }
const attached = (extra = {}) =>
  ({
    claudeCodePreview: { sessionConfig: reported, ...extra },
  }) as unknown as Parameters<typeof withSavedConfig>[0]

test('an offline computer still shows the list its session last reported, with the saved pick', () => {
  const state = withSavedConfig(attached({ pendingSessionConfig: { effort: 'high' } }), empty)

  expect(state.status).toBe('offline')
  expect(state.reason).toBe('unreported')
  expect(state.options.map((option) => [option.kind, option.currentValue])).toEqual([
    ['model', 'astra'],
    ['effort', 'high'],
  ])
  expect(state.options[0]?.options).toHaveLength(2)
})

test('a conversation that never started shows its saved pick alone', () => {
  const state = withSavedConfig(
    { initialSessionConfig: { model: 'sol', effort: 'low', fast: 'default' } },
    empty,
  )

  expect(state.status).toBe('offline')
  expect(state.options).toEqual([
    {
      id: 'model',
      name: 'Model',
      kind: 'model',
      currentValue: 'sol',
      options: [{ value: 'sol', name: 'sol' }],
    },
    {
      id: 'effort',
      name: 'Effort',
      kind: 'effort',
      currentValue: 'low',
      options: [{ value: 'low', name: 'low' }],
    },
  ])
})

test('a live list, an unsupported runtime and nothing saved stay as they are', () => {
  const live: SessionConfigState = { status: 'ready', options: reported }

  expect(withSavedConfig(attached(), live)).toBe(live)
  const unsupported: SessionConfigState = { status: 'unsupported', options: [] }

  expect(withSavedConfig(attached(), unsupported)).toBe(unsupported)
  expect(withSavedConfig({}, empty)).toBe(empty)
  expect(withSavedConfig({ initialSessionConfig: { model: 'default' } }, empty)).toBe(empty)
})

test('a local runtime is offline while its computer reports none of its agents', async () => {
  const codex = 'local_u1_mac_codex'
  const reporting = async () => ({
    status: { agents: { codex: { cli: { installed: true, loggedIn: true } } } },
  })

  expect(await localRuntimeOffline(codex, async () => null)).toBe(true)
  expect(await localRuntimeOffline(codex, async () => ({ status: { agents: {} } }))).toBe(true)
  expect(await localRuntimeOffline(codex, reporting)).toBe(false)
  expect(await localRuntimeOffline('box-runtime', async () => null)).toBe(false)
  expect(await localRuntimeOffline(undefined, async () => null)).toBe(false)
})

test('an offline computer with nothing saved ends the wait as offline', () => {
  expect(withSavedConfig({}, empty, true)).toEqual({ ...empty, status: 'offline' })
})
