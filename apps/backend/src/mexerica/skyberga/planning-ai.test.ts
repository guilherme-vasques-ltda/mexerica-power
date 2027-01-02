// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { choosePlanningAi, stillAllowed } from './planning-ai'

const connection = {
  teamId: 'team',
  ownerId: 'owner',
  runtimeId: 'runtime',
  connectionId: 'plan',
  service: 'service',
  model: 'light',
  effort: 'low',
  available: true,
  charge: 'included' as const,
  allowedForSkyberga: false,
}
const approval = { service: 'service', model: 'light', effort: 'low', medianModelMs: 40 }
const owner = { userId: 'owner', teamId: 'team' }

describe('Skyberga planner', () => {
  test('an empty approved list or the Agent preference changes nothing', () => {
    expect(choosePlanningAi('fast', owner, [connection], [])).toBeUndefined()
    expect(choosePlanningAi('agent', owner, [connection], [approval])).toBeUndefined()
  })

  test('uses only a connected, approved combination for the person and exact effort', () => {
    expect(choosePlanningAi('fast', owner, [connection], [approval])).toBe(connection)
    for (const changed of [
      { ownerId: 'someone-else' },
      { teamId: 'other-team' },
      { service: 'another-service' },
      { effort: 'high' },
      { available: false },
      { model: 'other' },
    ])
      expect(
        choosePlanningAi('fast', owner, [{ ...connection, ...changed }], [approval]),
      ).toBeUndefined()
  })

  test('uses the fastest approved connected setup but never an unchosen metered key', () => {
    const metered = {
      ...connection,
      model: 'quicker',
      connectionId: 'key',
      charge: 'metered' as const,
    }
    const approvals = [approval, { ...approval, model: 'quicker', medianModelMs: 20 }]

    expect(choosePlanningAi('fast', owner, [metered, connection], approvals)).toBe(connection)
    const allowed = { ...metered, allowedForSkyberga: true }

    expect(choosePlanningAi('fast', owner, [connection, allowed], approvals)).toBe(allowed)
    expect(stillAllowed(owner, allowed, [connection, metered], approvals)).toBe(false)
    expect(
      stillAllowed(owner, connection, [{ ...connection, connectionId: 'new' }], approvals),
    ).toBe(false)
    expect(stillAllowed(owner, connection, [{ ...connection, charge: 'metered' }], approvals)).toBe(
      false,
    )
  })
})
