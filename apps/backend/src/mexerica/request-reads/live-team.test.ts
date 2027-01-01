import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { isActiveTeamMember } from '@/lib/agent/devices/team-membership'
import { getTeamMembership } from '@/lib/identity/teams'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { withRequestReads } from './reads'

import type * as dbActual from '@/lib/db'

const memory = portabilityDb()
let reads = 0

useDb({
  db: () => {
    reads++

    return memory
  },
})

test('one request reads its team once, and the next one sees who was removed', async () => {
  const teams = memory.collection('teams')
  const [team, member, removed] = [new ObjectId(), new ObjectId(), new ObjectId()]
  const at = new Date()
  const ids = {
    team: team.toHexString(),
    member: member.toHexString(),
    gone: removed.toHexString(),
  }

  await teams.insertOne({
    _id: team,
    name: 'Equipe',
    ownerID: member,
    members: [
      { userId: member, role: 'EDITOR', joinedAt: at },
      { userId: removed, role: 'EDITOR', joinedAt: at, deletedAt: at },
    ],
    createdAt: at,
    updatedAt: at,
  })

  await withRequestReads(async () => {
    expect((await getTeamMembership(ids.member, ids.team))?.role).toBe('EDITOR')
    expect(await isActiveTeamMember(ids.member, ids.team)).toBe(true)
    expect(await getTeamMembership(ids.gone, ids.team)).toBeNull()
    expect(await isActiveTeamMember(ids.gone, ids.team)).toBe(false)
  })
  expect(reads).toBe(1)

  await teams.updateOne({ _id: team }, { $set: { members: [] } })
  await withRequestReads(async () => {
    expect(await getTeamMembership(ids.member, ids.team)).toBeNull()
  })
  expect(reads).toBe(2)
})
