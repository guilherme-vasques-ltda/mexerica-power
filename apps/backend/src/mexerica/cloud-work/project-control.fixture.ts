import { cloudDeviceId } from './device'
import { cloudWorkRuntime } from './place'

import type { CloudMachine } from '../box-drivers/machines'
import type { controlProjectCloudWork } from './project-control'
import type { CloudWorkSpan } from './spans'

const scope = { teamId: 'team', userId: 'person' }
const owner = { ...scope, projectId: 'project' }
const sessionId = 'work'
const cloudOwner = { ...scope, workId: sessionId }
const deviceId = cloudDeviceId(cloudOwner)
const now = new Date('2026-01-01T00:00:00Z')
const machine: CloudMachine = {
  _id: 'machine',
  ...cloudOwner,
  deviceId,
  createdBy: scope.userId,
  provider: 'boat-test',
  ephemeral: false,
  createdAt: now,
}
const span: CloudWorkSpan = {
  _id: 'span',
  ...scope,
  cloudMachineId: machine._id,
  microsPerHour: 100,
  from: now,
  until: new Date('2026-01-01T01:00:00Z'),
  readyAt: now,
  open: true,
}

export function deviceFixture({
  active,
  working = false,
  available = true,
  moved = false,
}: {
  active: boolean
  working?: boolean
  available?: boolean
  moved?: boolean
}) {
  const calls: string[] = []
  const deps: NonNullable<Parameters<typeof controlProjectCloudWork>[3]> = {
    works: () =>
      Promise.resolve([
        {
          sessionId,
          title: 'A new work',
          runtimeId: moved ? 'another-runtime' : cloudWorkRuntime(cloudOwner),
        },
      ]),
    device: () =>
      Promise.resolve({
        userId: scope.userId,
        deviceId,
        label: 'Mexerica Cloud',
        platform: 'linux',
        allowLocalExec: true,
        cloudWork: { workId: sessionId, teamId: scope.teamId },
        createdAt: now,
        updatedAt: now,
      }),
    machine: () => Promise.resolve(machine),
    span: () => Promise.resolve(active ? span : null),
    present: () => Promise.resolve(active),
    available: () => Promise.resolve({ available, hoursLeft: available ? 1 : 0 }),
    busy: () => Promise.resolve(working),
    sleep: () => {
      calls.push('sleep')

      return Promise.resolve()
    },
    start: () => {
      calls.push('resume')

      return Promise.resolve({ cloudMachineId: machine._id, done: Promise.resolve(true) })
    },
  }

  return { owner, sessionId, calls, deps }
}
