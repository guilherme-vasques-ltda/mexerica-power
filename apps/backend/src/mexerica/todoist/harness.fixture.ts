// The team, the people and the simulated Todoist the MongoDB suites share. Never the default database.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { connectDb, db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { completeSignIn, finishCallback, startSignIn } from './flow'
import { todoistClients, todoistConnections, todoistPending, todoistSyncs } from './store'
import { fakeTodoist } from './todoist.fixture'

import type { Owner } from './connections'
import type { TodoistPurpose } from './store'
import type { FakeAccount, FakeTodoist } from './todoist.fixture'

export const teamId = new ObjectId().toHexString()
export const userId = new ObjectId().toHexString()
export const otherId = new ObjectId().toHexString()
export const BOT = 'todoist-bot-1'
export const OTHER_BOT = 'todoist-bot-2'
export const initiator = 'i'.repeat(43)
export const owner = (): Owner => ({ teamId, userId, membership: 0 })

const saved = { calendar: config.mexericaGoogleCalendar, url: config.agent.publicBackendUrl }

export async function open() {
  if (
    config.mongoUri !== process.env.TEST_MONGODB_URI ||
    !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
  )
    throw new Error('Use an isolated nuphos_test database')
  await connectDb()
  config.mexericaGoogleCalendar = {
    ...saved.calendar,
    encryptionKey: 'b'.repeat(64),
    encryptionKeyPrevious: undefined,
    encryptionKeyId: 'k1',
  }
  config.agent.publicBackendUrl = 'https://api.example.test'
}

export function restore() {
  config.mexericaGoogleCalendar = saved.calendar
  config.agent.publicBackendUrl = saved.url
  delete process.env.MEXERICA_TODOIST
}

export async function seedTeam(entries: { userId: string; ended?: boolean }[]) {
  await teams().deleteOne({ _id: new ObjectId(teamId) })
  await teams().insertOne({
    _id: new ObjectId(teamId),
    name: 'Equipe Teste',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: entries.map((entry, at) => ({
      userId: new ObjectId(entry.userId),
      role: 'MEMBER',
      joinedAt: new Date(at),
      ...(entry.ended ? { deletedAt: new Date() } : {}),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

export async function reset(): Promise<FakeTodoist> {
  delete process.env.MEXERICA_TODOIST
  for (const each of [todoistClients(), todoistPending(), todoistConnections(), todoistSyncs()])
    await each.deleteMany({} as never)
  await db().collection('mexerica_personal_tasks_v1').deleteMany({})
  await users().deleteMany({ _id: { $in: [new ObjectId(userId), new ObjectId(otherId)] } })
  await users().insertMany(
    [userId, otherId].map((id) => ({
      _id: new ObjectId(id),
      email: `${id}@example.test`,
      name: 'Pessoa Teste',
    })) as never,
  )
  await agentConversations().deleteMany({ sessionId: { $in: [BOT, OTHER_BOT] } })
  await agentConversations().insertMany([
    { sessionId: BOT, userId, teamId, avatar: '05-rembrandt', title: 'Tarefas' },
    { sessionId: OTHER_BOT, userId: otherId, teamId, avatar: '05-rembrandt', title: 'Outro' },
  ] as never)
  await seedTeam([{ userId }, { userId: otherId }])

  return fakeTodoist()
}

/** The whole sign-in, from the app to Todoist and back. */
export async function connect(
  todoist: FakeTodoist,
  account: FakeAccount,
  purpose: TodoistPurpose,
  readOnly = false,
) {
  const deps = { fetch: todoist.fetch }
  const started = await startSignIn({ teamId, userId, purpose, initiator }, deps)
  const returned = await finishCallback(
    todoist.approve(started.authorizeUrl, account, readOnly),
    deps,
  )

  if ('error' in returned) throw new Error(returned.error)

  return completeSignIn({ teamId, userId, initiator, ...returned }, deps)
}
