import { describe, expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'

import { projectCloudWork } from './project-status'

const owner = { teamId: 'team', userId: 'person', projectId: 'project' }
const cloud = (workId: string, teamId = owner.teamId) => ({
  deviceId: workId,
  cloudWork: { workId, teamId },
})
const runtime = (deviceId: string) =>
  localRuntimeId({ userId: owner.userId, deviceId, provider: 'pi' })

describe('project cloud work', () => {
  test('reads presence only for personal work still assigned to the cloud in this project', async () => {
    const seen: string[] = []
    const work = await projectCloudWork(owner, {
      devices: async (teamId, userId) => {
        expect({ teamId, userId }).toEqual({ teamId: owner.teamId, userId: owner.userId })

        return [
          cloud('online'),
          cloud('offline'),
          cloud('moved'),
          cloud('not-in-project'),
          cloud('other-team', 'elsewhere'),
        ]
      },
      works: async (scope, sessions) => {
        expect(scope).toEqual(owner)
        expect(sessions).toEqual(['online', 'offline', 'moved', 'not-in-project'])

        return [
          { sessionId: 'online', runtimeId: runtime('online'), title: 'First work' },
          { sessionId: 'offline', runtimeId: runtime('offline'), title: 'Second work' },
          { sessionId: 'moved', runtimeId: runtime('local'), title: 'Moved work' },
        ]
      },
      isPresent: async (userId, deviceId) => {
        expect(userId).toBe(owner.userId)
        seen.push(deviceId)

        return deviceId === 'online'
      },
      state: (_, __, ___, online) =>
        Promise.resolve<'online' | 'offline'>(online ? 'online' : 'offline'),
    })

    expect(work).toEqual([
      { sessionId: 'online', title: 'First work', online: true, state: 'online' },
      { sessionId: 'offline', title: 'Second work', online: false, state: 'offline' },
    ])
    expect(seen).toEqual(['online', 'offline'])
  })
})
