import { describe, expect, test } from 'bun:test'

import { readsConversation } from '@/lib/agent/db/access'
import {
  computerUseGap,
  resolveConversationAccess,
  resolveConversationAccessList,
} from '@/lib/agent/devices/conversation-computer'

import type { DeviceAccessDeps } from '@/lib/agent/devices/box-access'
import type { AgentDevice } from '@/lib/agent/devices/store'

// The two group chat fixes from the origin (a group chat's recorded computer decides nothing, and
// none is recorded on it any more) together with the rule that using a shared computer never opens
// a private conversation to someone who was not invited.

const TEAM = 'team'
const mac = {
  userId: 'owner',
  deviceId: 'mac',
  label: 'Mac',
  createdAt: new Date(0),
  access: [{ teamId: TEAM, everyone: false, userIds: ['invited', 'colleague'], managerIds: [] }],
} as unknown as AgentDevice
const deps: DeviceAccessDeps = {
  getDevice: async (userId, deviceId) => (userId === 'owner' && deviceId === 'mac' ? mac : null),
  listDevices: async () => [],
  listBoxes: async () => [],
  listGranted: async () => [],
  findGranted: async (_team, deviceId) => (deviceId === 'mac' ? [mac] : []),
  role: async () => 'EDITOR',
}
const privateGroup = {
  userId: 'owner',
  teamId: TEAM,
  kind: 'channel',
  generalAccess: 'none' as const,
  participantIds: ['invited', 'lost-computer'],
}

describe('a private group chat that recorded a computer', () => {
  for (const runtimeId of ['local_owner_mac', 'local_owner_gone', undefined]) {
    const group = { ...privateGroup, runtimeId }

    test(`its participants reply, with or without that computer (${runtimeId ?? 'none'})`, async () => {
      expect(await resolveConversationAccess(group, 'invited', deps)).toBe('reply')
      expect(await resolveConversationAccess(group, 'lost-computer', deps)).toBe('reply')
      expect(await resolveConversationAccess(group, 'owner', deps)).toBe('owner')
    })

    test(`using the computer opens it to nobody who was not invited (${runtimeId ?? 'none'})`, async () => {
      expect(await resolveConversationAccess(group, 'colleague', deps)).toBeNull()
      expect(await resolveConversationAccess(group, 'stranger', deps)).toBeNull()
      expect(await resolveConversationAccessList([group], 'colleague', deps)).toEqual([null])
      expect(readsConversation(group, 'colleague')).toBe(false)
    })
  }

  test('a team-readable group chat lets the computer grant no reply', async () => {
    const group = { ...privateGroup, generalAccess: 'view' as const, runtimeId: 'local_owner_mac' }

    expect(await resolveConversationAccess(group, 'colleague', deps)).toBe('view')
    expect(await resolveConversationAccess(group, 'invited', deps)).toBe('reply')
  })

  test('nobody is told they are missing a computer the group chat does not run on', async () => {
    const group = { ...privateGroup, runtimeId: 'local_owner_mac' }

    expect(await computerUseGap(group, 'owner', ['stranger'], deps)).toBeUndefined()
  })
})

describe('a private chat on a shared computer keeps its rule', () => {
  const chat = {
    userId: 'owner',
    teamId: TEAM,
    generalAccess: 'none' as const,
    participantIds: ['invited', 'lost-computer'],
    runtimeId: 'local_owner_mac',
  }

  test('an invitee replies only while they may use the computer', async () => {
    expect(await resolveConversationAccess(chat, 'invited', deps)).toBe('reply')
    expect(await resolveConversationAccess(chat, 'lost-computer', deps)).toBe('view')
  })

  test('using the computer opens it to nobody who was not invited', async () => {
    expect(await resolveConversationAccess(chat, 'colleague', deps)).toBeNull()
    expect(
      await resolveConversationAccessList(
        [{ ...privateGroup, runtimeId: chat.runtimeId }, chat],
        'colleague',
        deps,
      ),
    ).toEqual([null, null])
  })
})
