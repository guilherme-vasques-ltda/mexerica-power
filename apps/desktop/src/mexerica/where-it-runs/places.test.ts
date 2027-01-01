import assert from 'node:assert/strict'
import { test } from 'node:test'

import { places } from './places.ts'

import type { AgentDevice } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'

const thisComputer = { userId: 'me', deviceId: 'mac' }

function agent(
  id: string,
  deviceId: string | null,
  local: Partial<NonNullable<RuntimeInstance['local']>> = {},
  extra: Partial<RuntimeInstance> = {},
): RuntimeInstance {
  return {
    id,
    provider: 'claude-code',
    label: 'Claude Code',
    status: 'active',
    kind: deviceId ? 'local' : 'managed',
    createdAt: '',
    ...(deviceId && {
      local: {
        ownerUserId: 'me',
        deviceId,
        deviceLabel: `${deviceId}-box.local`,
        signedIn: true,
        ...local,
      },
    }),
    ...extra,
  } as RuntimeInstance
}

const device = (deviceId: string, extra: Partial<AgentDevice> = {}): AgentDevice => ({
  deviceId,
  label: `${deviceId}-box.local`,
  platform: 'linux',
  online: true,
  ...extra,
})

const list = (options: RuntimeInstance[], devices: AgentDevice[] = []) =>
  places({
    options,
    devices,
    value: { id: 'here', provider: 'claude-code', label: 'Claude Code' },
    thisComputer,
  })

test('one place per computer, without the current one', () => {
  const found = list([
    agent('here', 'mac'),
    agent('here-codex', 'mac', {}, { provider: 'codex' }),
    agent('there', 'linux'),
    agent('there-too', 'linux', {}, { label: 'Work' }),
  ])

  assert.deepEqual(found.current, { kind: 'this', name: 'mac box' })
  assert.deepEqual(
    found.places.map(({ kind, name, runtimeId }) => ({ kind, name, runtimeId })),
    [{ kind: 'other', name: 'linux box', runtimeId: 'there' }],
  )
})

test('this computer and the cloud are told apart', () => {
  const found = list(
    [agent('here', 'linux'), agent('mine', 'mac'), agent('cloud', null)],
    [device('linux'), device('mac')],
  )

  assert.deepEqual(
    found.places.map(({ kind, runtimeId }) => [kind, runtimeId]),
    [
      ['this', 'mine'],
      ['cloud', 'cloud'],
    ],
  )
})

test('among several agents of the AI, the one of the same name takes the move', () => {
  const found = list([
    agent('here', 'mac', { agentLabel: 'Work' }),
    agent('personal', 'linux', { agentLabel: 'Personal' }),
    agent('work', 'linux', { agentLabel: 'Work' }),
  ])

  assert.equal(found.places[0]?.runtimeId, 'work')
})

test('a place that cannot take the conversation says why', () => {
  const found = list(
    [
      agent('here', 'mac'),
      agent('off', 'a', { online: false }),
      agent('codex', 'b', {}, { provider: 'codex' }),
      agent('out', 'c', { signedIn: false }),
      agent('full', 'd'),
      agent('gone', 'e', { agentUnavailable: true, online: false }),
    ],
    [device('d', { memoryBlocked: true }), device('f', { online: false }), device('g')],
  )

  assert.deepEqual(
    Object.fromEntries(found.places.map((place) => [place.name, place.disabledReason])),
    {
      'a box': 'Turned off',
      'b box': 'No Claude Code',
      'c box': 'Claude Code needs sign-in',
      'd box': 'No free memory',
      'e box': 'No Claude Code',
      'f box': 'Turned off',
      'g box': 'No Claude Code',
    },
  )
  assert.ok(found.places.every((place) => !place.runtimeId))
})

test('no other computer is an empty list', () => {
  assert.deepEqual(list([agent('here', 'mac')], [device('mac')]).places, [])
})
