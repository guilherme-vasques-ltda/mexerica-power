import assert from 'node:assert/strict'
import test from 'node:test'

import { chatEngines } from './chatEngines.ts'

import type { RuntimeInstance } from '../../types/runtime.ts'

const local = (deviceId: string, deviceLabel: string, extra: object = {}) => ({
  ownerUserId: 'user-1',
  deviceId,
  deviceLabel,
  ...extra,
})

function agent(id: string, provider: string, more: Partial<RuntimeInstance> = {}): RuntimeInstance {
  return {
    id,
    provider: provider as RuntimeInstance['provider'],
    label: id,
    status: 'active',
    kind: 'local',
    createdAt: '2026-12-01T00:00:00Z',
    ...more,
  }
}

const laptopCodex = agent('codex-laptop', 'codex', { local: local('laptop', 'Work laptop') })
const laptopClaude = agent('claude-laptop', 'claude-code', {
  local: local('laptop', 'Work laptop'),
})
const desktopClaude = agent('claude-desktop', 'claude-code', {
  local: local('desktop', 'Home desktop'),
})
const cloudOpenCode = agent('opencode-cloud', 'opencode', { kind: 'managed' })

test('one engine per agent kind, in the app order, the chat one marked', () => {
  const engines = chatEngines(
    [cloudOpenCode, laptopCodex, desktopClaude, laptopClaude],
    'codex-laptop',
  )

  assert.deepEqual(
    engines.map((engine) => [engine.key, engine.label, engine.current]),
    [
      ['provider:claude-code', 'Claude Code', false],
      ['provider:codex', 'Codex', true],
      ['provider:opencode', 'OpenCode', false],
    ],
  )
})

test('a chat whose model is gone is offered every other engine, and not the one it leaves', () => {
  const gone = agent('pi-laptop', 'pi', {
    local: local('laptop', 'Work laptop', { modelOff: true }),
  })
  const engines = chatEngines([gone, laptopCodex], 'pi-laptop')

  assert.deepEqual(
    engines.map(({ key, current }) => [key, current]),
    [['provider:codex', false]],
  )
})

test('an engine lists where it runs, this computer first, another computer marked', () => {
  const claude = chatEngines([desktopClaude, laptopClaude, laptopCodex], 'codex-laptop')[0]

  assert.deepEqual(
    claude?.places.map((place) => [place.instance.id, place.label, place.otherMachine]),
    [
      ['claude-laptop', 'Work laptop', false],
      ['claude-desktop', 'Home desktop', true],
    ],
  )
})

test('the cloud is named, and an offline computer is listed but blocked', () => {
  const offline = agent('claude-off', 'claude-code', {
    local: local('old', 'Old laptop', { online: false }),
  })
  const [claude, open] = chatEngines([offline, cloudOpenCode, laptopCodex], 'codex-laptop').filter(
    (engine) => engine.key !== 'provider:codex',
  )

  assert.equal(claude?.places[0]?.blocked, 'Offline')
  assert.equal(open?.places[0]?.label, 'Cloud')
  assert.equal(open?.places[0]?.blocked, null)
})

test('agents the catalog does not offer stay out, except the one the chat is on', () => {
  const disabled = agent('claude-disabled', 'claude-code', { status: 'disabled' })
  const pending = agent('codex-pending', 'codex', { notReady: true })

  assert.deepEqual(chatEngines([disabled, pending], undefined), [])
  assert.deepEqual(
    chatEngines([disabled, pending], 'codex-pending').map((engine) => engine.key),
    ['provider:codex'],
  )
})

test('a brand this app never shows is left out of the rail', () => {
  const hidden = agent('hidden', 'pi', { local: local('laptop', 'Work laptop') })

  assert.deepEqual(
    chatEngines([hidden, laptopCodex], 'codex-laptop').map((engine) => engine.key),
    ['provider:codex'],
  )
})

test('a Connect your AI card is an engine of its own, named and marked by its card', () => {
  const card = agent('opencode-card', 'opencode', { local: local('laptop', 'Work laptop') })
  const engines = chatEngines(
    [cloudOpenCode, card],
    'opencode-cloud',
    new Map([['opencode-card', 'Maritaca']]),
  )

  assert.deepEqual(
    engines.map((engine) => [engine.key, engine.label, engine.iconRuntimeId]),
    [
      ['provider:opencode', 'OpenCode', undefined],
      ['card:opencode-card', 'Maritaca', 'opencode-card'],
    ],
  )
})

test('two agents of one engine on one computer are told apart by their own names', () => {
  const second = agent('claude-laptop-2', 'claude-code', {
    label: 'Work account',
    local: local('laptop', 'Work laptop', { agentLabel: 'Work account' }),
  })
  const claude = chatEngines([laptopClaude, second], 'claude-laptop')[0]

  assert.deepEqual(
    claude?.places.map((place) => [place.current, place.detail]),
    [
      [true, 'claude-laptop'],
      [false, 'Work account'],
    ],
  )
})

test('the keys this computer’s own agent serves are offered, without its brand', () => {
  const keys = agent('keys', 'pi', { local: local('laptop', 'Work laptop') })
  const engines = chatEngines(
    [keys, laptopCodex],
    'codex-laptop',
    new Map([['keys', 'Access keys']]),
  )

  assert.deepEqual(engines.find(({ key }) => key === 'card:keys')?.label, 'Access keys')
})
