import { describe, expect, mock, test } from 'bun:test'

import { decisionConnections, personalDecision } from './director-connections'

import type { AgentDevice } from '@/lib/agent/devices/store'

const scope = { userId: 'owner', teamId: 'team' }
const state = {
  owner: 'Confira o relatório local.',
  question: 'Posso consultar o relatório?',
  interrupted: false,
}
const selected = { id: 'a'.repeat(64), route: 'openrouter-gemini' as const }
const device = { userId: 'owner', deviceId: 'device', label: 'Laptop' } as AgentDevice

function fixture() {
  const request = mock(async (_target: unknown, body: Record<string, unknown>) =>
    body.op === 'list'
      ? { directorDecision: { options: [selected] } }
      : { directorDecision: { score: 0.97 } },
  )
  const deps = {
    member: mock(async () => true),
    active: mock(async () => true),
    devices: mock(async () => [device]),
    request,
  }

  return deps
}

describe('Director and the owner’s Desktop', () => {
  test('only the selected connection receives a check, and only the public reference leaves the service', async () => {
    const deps = fixture()
    const [choice] = await decisionConnections(scope, deps)

    expect(choice).toEqual({
      label: 'Laptop',
      id: expect.stringMatching(/^[a-f0-9]{64}$/u),
      route: selected.route,
    })
    expect(choice!.id).not.toBe(selected.id)
    expect(deps.request.mock.calls[0]![1]).toEqual({
      ...scope,
      deviceId: 'device',
      method: 'directorDecision',
      op: 'list',
    })
    expect(await personalDecision(scope, choice!.id, state, Date.now() + 5000, deps)).toBeCloseTo(
      0.97,
    )
    const [target, body] = deps.request.mock.calls.at(-1)!

    expect(target).toEqual({ ...scope, deviceId: 'device', actorId: 'owner' })
    expect(body).toEqual({
      ...scope,
      deviceId: 'device',
      method: 'directorDecision',
      op: 'check',
      state,
      id: selected.id,
      timeoutMs: expect.any(Number),
    })
  })
  test('changing team, device, membership or presence never transfers a choice', async () => {
    const deps = fixture()
    const [choice] = await decisionConnections(scope, deps)
    const ask = (teamId = 'team') =>
      personalDecision({ ...scope, teamId }, choice!.id, state, Date.now() + 5000, deps)

    expect(await ask('other')).toBeNull()
    deps.devices.mockResolvedValueOnce([{ ...device, deviceId: 'other' }])
    expect(await ask()).toBeNull()
    deps.devices.mockResolvedValueOnce([{ ...device, userId: 'other' }])
    expect(await ask()).toBeNull()
    deps.member.mockResolvedValueOnce(false)
    expect(await ask()).toBeNull()
    deps.active.mockResolvedValueOnce(false)
    expect(await ask()).toBeNull()
    expect(deps.request.mock.calls.every(([, r]) => r.op === 'list')).toBe(true)
  })
  test('offline, malformed and expired devices never agree', async () => {
    const deps = fixture()
    const [choice] = await decisionConnections(scope, deps)

    deps.request.mockRejectedValueOnce(new Error('offline'))
    expect(await decisionConnections(scope, deps)).toEqual([])
    const ask = (ms = 5000) => personalDecision(scope, choice!.id, state, Date.now() + ms, deps)

    expect(await ask(-10)).toBeNull()
    deps.request
      .mockResolvedValueOnce({ directorDecision: { options: [selected] } })
      .mockResolvedValueOnce({ directorDecision: { score: 2 } })
    expect(await ask()).toBeNull()
  })
})
