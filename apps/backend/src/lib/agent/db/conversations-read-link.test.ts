// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type * as dbActual from '@/lib/db'

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const OWNER = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const USER = 'cccccccccccccccccccccccc'
const mac = {
  userId: OWNER,
  deviceId: 'mac',
  label: 'Mac',
  createdAt: new Date(0),
  access: [{ teamId: TEAM, everyone: false, userIds: [USER], managerIds: [] }],
} as unknown as AgentDevice
let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })
useAgentDeviceStore({
  getAgentDevice: async (owner, id) => (owner === OWNER && id === 'mac' ? mac : null),
  findGrantedDevices: async (_team, id) => (id === 'mac' ? [mac] : []),
  listTeamBoxes: async () => [],
})
const { getReadableConversation } = await import('./conversations')

beforeEach(async () => {
  memory = portabilityDb()
  const createdAt = new Date(0)

  await teams().insertOne({
    _id: new ObjectId(TEAM),
    ownerID: new ObjectId(OWNER),
    name: 'Test team',
    avatarUrl: '',
    contactEmails: [],
    createdAt,
    updatedAt: createdAt,
    members: [
      { userId: new ObjectId(OWNER), role: 'ADMINISTRATOR', joinedAt: createdAt },
      { userId: new ObjectId(USER), role: 'EDITOR', joinedAt: createdAt },
    ],
  })
  memory.rows('agent_conversations').push(
    {
      sessionId: 'on-mac',
      userId: OWNER,
      teamId: TEAM,
      generalAccess: 'none',
      runtimeId: `local_${OWNER}_mac`,
    },
    { sessionId: 'managed', userId: OWNER, teamId: TEAM, generalAccess: 'none' },
  )
})

test('using the computer never opens a private conversation by link without an invite', async () => {
  expect(await getReadableConversation('on-mac', USER, TEAM)).toBeNull()
  expect(await getReadableConversation('on-mac', 'stranger', TEAM)).toBeNull()
})

test('an invitee who may use the computer opens it by link', async () => {
  memory.rows('agent_conversations').push({
    sessionId: 'invited',
    userId: OWNER,
    teamId: TEAM,
    generalAccess: 'none',
    participantIds: [USER],
    runtimeId: `local_${OWNER}_mac`,
  })

  expect(await getReadableConversation('invited', USER, TEAM)).toMatchObject({
    sessionId: 'invited',
  })
})

test('a conversation on no one’s computer opens only to whom it is shared with', async () => {
  expect(await getReadableConversation('managed', USER, TEAM)).toBeNull()
})

test('without a team only the owner reads', async () => {
  expect(await getReadableConversation('on-mac', USER)).toBeNull()
})

test('without a team the read scope matches the team one', async () => {
  memory
    .rows('agent_conversations')
    .push({ sessionId: 'record', userId: OWNER, teamId: TEAM, external: 'slack' })

  expect(await getReadableConversation('managed', OWNER)).toMatchObject({ sessionId: 'managed' })
  expect(await getReadableConversation('record', OWNER)).toBeNull()
})
