// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { choosePlanningAi, stillAllowed } from './planning-ai'

const connection = {
  teamId: 'team',
  ownerId: 'owner',
  runtimeId: 'runtime',
  connectionId: 'plan',
  connectionVersion: 'first',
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
    expect(choosePlanningAi('fast', owner, connection, [connection], [])).toBeUndefined()
    expect(choosePlanningAi('agent', owner, connection, [connection], [approval])).toBeUndefined()
  })

  test('uses only a connected, approved combination for the person and exact effort', () => {
    expect(choosePlanningAi('fast', owner, connection, [connection], [approval])).toBe(connection)
    for (const changed of [
      { ownerId: 'someone-else' },
      { teamId: 'other-team' },
      { service: 'another-service' },
      { effort: 'high' },
      { available: false },
      { model: 'other' },
    ])
      expect(
        choosePlanningAi('fast', owner, connection, [{ ...connection, ...changed }], [approval]),
      ).toBeUndefined()
  })

  test('another included service or account needs explicit consent', () => {
    const other = { ...connection, connectionId: 'other-plan' }
    const otherService = { ...other, service: 'other-service' }
    const otherApproval = { ...approval, service: otherService.service }

    expect(choosePlanningAi('fast', owner, connection, [other], [approval])).toBeUndefined()
    expect(
      choosePlanningAi('fast', owner, connection, [otherService], [otherApproval]),
    ).toBeUndefined()
    expect(
      choosePlanningAi(
        'fast',
        owner,
        connection,
        [{ ...other, allowedForSkyberga: true }],
        [approval],
      ),
    ).toMatchObject({ connectionId: 'other-plan' })
  })

  test('prefers the included plan and rechecks the preference, consent and credential', () => {
    const metered = {
      ...connection,
      model: 'quicker',
      connectionId: 'key',
      charge: 'metered' as const,
    }
    const approvals = [approval, { ...approval, model: 'quicker', medianModelMs: 20 }]

    expect(choosePlanningAi('fast', owner, connection, [metered, connection], approvals)).toBe(
      connection,
    )
    expect(choosePlanningAi('fast', owner, connection, [metered], approvals)).toBeUndefined()
    const allowed = { ...metered, allowedForSkyberga: true }

    expect(choosePlanningAi('fast', owner, connection, [allowed, connection], approvals)).toBe(
      connection,
    )
    expect(choosePlanningAi('fast', owner, connection, [allowed], approvals)).toBe(allowed)
    expect(stillAllowed('agent', owner, connection, allowed, [allowed], approvals)).toBe(false)
    expect(stillAllowed('fast', owner, connection, allowed, [metered], approvals)).toBe(false)
    expect(
      stillAllowed(
        'fast',
        owner,
        connection,
        connection,
        [{ ...connection, connectionId: 'new' }],
        approvals,
      ),
    ).toBe(false)
    expect(
      stillAllowed(
        'fast',
        owner,
        connection,
        allowed,
        [{ ...allowed, connectionVersion: 'rotated' }],
        approvals,
      ),
    ).toBe(false)
    expect(
      stillAllowed(
        'fast',
        owner,
        connection,
        connection,
        [{ ...connection, charge: 'metered' }],
        approvals,
      ),
    ).toBe(false)
  })
})
