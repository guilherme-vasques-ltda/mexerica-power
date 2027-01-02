import assert from 'node:assert/strict'
import test from 'node:test'

import { automaticWorkDestination, workDestinationKey } from './automatic-work.ts'

import type { RuntimeInstance } from '../../types/runtime.ts'
import type { CloudAvailability } from './cloud-work.ts'

const computer = { userId: 'sender', deviceId: 'here' }
const personal: RuntimeInstance = {
  id: 'local_sender_here_pi',
  provider: 'pi',
  label: 'My Agent',
  status: 'active',
  kind: 'local',
  createdAt: '',
  local: {
    ownerUserId: computer.userId,
    deviceId: computer.deviceId,
    deviceLabel: 'My Computer',
    online: true,
    signedIn: true,
  },
}
const hours: CloudAvailability = { available: true, hoursLeft: 5 }
const rented = {
  ...personal,
  local: { ...personal.local!, box: { provider: 'instabox' as const } },
}
const select = (
  availability: CloudAvailability | undefined,
  agents = [personal],
  cloudCompatible = true,
) =>
  workDestinationKey(
    automaticWorkDestination({
      availability,
      agents,
      cloudCompatible,
      computer,
      userId: computer.userId,
    }),
  )

test('the isolated workspace from the active plan has priority for compatible work', () => {
  assert.equal(select(hours), 'cloud')
  assert.equal(select(hours, [personal], false), personal.id)
})

test('a missing plan, busy capacity or exhausted hours only offer a ready personal computer', () => {
  for (const reason of ['off', 'no_plan', 'no_hours', 'busy'] as const)
    assert.equal(select({ available: false, reason, hoursLeft: 0 }), personal.id)
  assert.equal(select({ available: false, reason: 'off', hoursLeft: 0 }, [rented]), undefined)
  assert.equal(
    select({ available: false, reason: 'off', hoursLeft: 0 }, [
      { ...personal, local: { ...personal.local!, ownerUserId: 'someone' } },
      { ...personal, local: { ...personal.local!, online: false } },
      { ...personal, local: { ...personal.local!, agentUnavailable: true, online: false } },
      { ...personal, kind: 'external', local: undefined },
    ]),
    undefined,
  )
})

test('a failed or still-pending check confirms no destination', () => {
  assert.equal(select(undefined), undefined)
})
