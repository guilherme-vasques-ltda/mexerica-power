// Which meetings a Bot reads, against what is stored (MEP-1974). Fictitious data in an isolated database.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { runWithHiddenSessions } from '@/lib/identity/token-team-scope'
import {
  attachMeetingTaskSession,
  createPendingMeetingBot,
  meetingBots,
} from '@/lib/meetings/bot-store'

import { nuphosGetMeeting, nuphosGetMeetingTranscript, nuphosListMeetings } from './meetings'

import type { McpCallContext } from './types'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const ana = new ObjectId()
const team = new ObjectId()
const teamId = team.toHexString()
const ctx = { userId: ana.toHexString(), teamId } as unknown as McpCallContext

async function meeting(parentBotSessionId: string, sessionId?: string) {
  const { _id } = await createPendingMeetingBot({
    teamId,
    userId: ctx.userId,
    parentBotSessionId,
    botName: 'Reunião',
    meetingUrl: 'https://meet.example.invalid/sala',
    platform: 'google_meet',
    accountKind: 'own',
    bindingId: null,
    region: 'us-west-2',
    capSeconds: 60,
  })

  if (sessionId) await attachMeetingTaskSession(_id, sessionId)

  return _id
}

describe.skipIf(!mongoEnabled)('the meetings a Bot reads (MEP-1974)', () => {
  const made: Record<string, string> = {}
  /** Which of the meetings the caller lists, and that it opens those and no other. */
  const read = async () => {
    const listed = JSON.stringify(await nuphosListMeetings({ team_id: teamId }, ctx))
    const names = Object.keys(made).filter((name) => listed.includes(made[name]!))

    for (const [name, meetingId] of Object.entries(made)) {
      for (const open of [nuphosGetMeeting, nuphosGetMeetingTranscript]) {
        const result = await open({ team_id: teamId, meeting_id: meetingId }, ctx)

        expect([name, result.isError === true]).toEqual([name, !names.includes(name)])
      }
    }

    return names
  }

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await teams().insertOne({
      _id: team,
      name: 'Equipe de teste',
      avatarUrl: '',
      ownerID: ana,
      contactEmails: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [{ userId: ana, role: 'ADMINISTRATOR', joinedAt: new Date() }],
    })
    made.ownPending = await meeting('own-bot')
    made.ownLinked = await meeting('own-bot', 'own-work')
    made.otherPending = await meeting('other-bot')
    made.otherLinked = await meeting('other-bot', 'other-work')
    made.broughtIn = await meeting('other-bot', 'brought-in')
  }, 60_000)

  afterAll(async () => {
    await meetingBots().deleteMany({ teamId })
    await teams().deleteOne({ _id: team })
    await closeDb()
  })

  test('their person reads them all', async () => {
    expect(await read()).toEqual(Object.keys(made))
  })

  test('a project’s Bot reads those of its project, linked to a conversation or not yet', async () => {
    const project = new Set(['own-bot', 'own-work', 'brought-in'])

    expect(await runWithHiddenSessions(new Set(), read, project)).toEqual([
      'ownPending',
      'ownLinked',
      'broughtIn',
    ])
  })

  test('another Bot does not read those of a conversation kept from it', async () => {
    expect(await runWithHiddenSessions(new Set(['own-bot', 'own-work']), read)).toEqual([
      'otherPending',
      'otherLinked',
      'broughtIn',
    ])
  })
})
