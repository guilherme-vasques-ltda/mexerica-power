// The order guard and who can read the object, on a real MongoDB through the conversation route.
import '@/routes/agent'

import { randomBytes, randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { agent } from '@/routes/agent/router'

import { recordLastTurn } from './turn'

const teamId = randomBytes(12).toString('hex')
const owner = randomBytes(12).toString('hex')
const participant = randomBytes(12).toString('hex')
const outsider = randomBytes(12).toString('hex')
let viewer = owner

useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
  authenticateToken: async () => ({ user: { id: viewer }, sessionId: 'signed-in-app' }) as never,
})

const app = new Hono().route('/agent', agent)

app.onError(errorHandler)

const uri = process.env.TEST_MONGODB_URI

describe.skipIf(!uri)('work execution on MongoDB', () => {
  let sessionId: string

  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    viewer = owner
    sessionId = randomUUID()
    await agentConversations().insertOne({
      sessionId,
      userId: owner,
      teamId,
      title: 'Work',
      firstMessage: 'go',
      messageCount: 1,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      participantIds: [participant],
      generalAccess: 'none',
      runtimeId: 'r1',
      runtimeLabel: 'Claude Code in Mac',
      settingsHistory: [],
      mexericaWorkRequest: {
        at: new Date('2026-05-01T09:00:00Z'),
        agentChosen: false,
        model: { value: 'claude-opus-5-5', source: 'inherited', applied: true },
      },
    })
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  const stored = async () => (await agentConversations().findOne({ sessionId }))?.mexericaLastTurn
  const turn = (startedAt: string) => ({
    sessionId,
    teamId,
    userId: owner,
    runtimeId: 'r1',
    startedAt: new Date(startedAt),
  })

  test('an earlier turn that finishes late never replaces a later one', async () => {
    await recordLastTurn(turn('2026-05-01T11:00:00Z'), 'normal', ['claude-opus-5-5'], new Date())
    await recordLastTurn(turn('2026-05-01T10:00:00Z'), 'failed', null, new Date())

    expect(await stored()).toMatchObject({ ended: 'normal', comparison: 'same' })
    await recordLastTurn(turn('2026-05-01T12:00:00Z'), 'interrupted', null, new Date())
    expect(await stored()).toMatchObject({ ended: 'interrupted', models: null })
    expect(await stored()).not.toHaveProperty('comparison')
  })

  test('a different model, changed by a person after delegating', async () => {
    await agentConversations().updateOne(
      { sessionId },
      {
        $set: {
          settingsHistory: [
            {
              at: new Date('2026-05-01T09:30:00Z'),
              actorId: owner,
              via: 'picker',
              model: { to: { value: 'claude-sonnet-5-5' } },
            },
          ],
        },
      },
    )
    await recordLastTurn(turn('2026-05-01T10:00:00Z'), 'normal', ['claude-sonnet-5-5'], new Date())

    expect(await stored()).toMatchObject({ comparison: 'different', repicked: true })
  })

  const read = async (as: string, team = teamId) => {
    viewer = as
    const response = await app.request(`/agent/conversations/${sessionId}?teamId=${team}`, {
      headers: { authorization: 'Bearer token' },
    })

    return { status: response.status, body: await response.text() }
  }

  test('owner and participant read it; someone without access reads nothing', async () => {
    await recordLastTurn(turn('2026-05-01T10:00:00Z'), 'normal', ['claude-opus-5-5'], new Date())

    for (const reader of [owner, participant]) {
      const { status, body } = await read(reader)

      expect(status).toBe(200)
      expect(body).toContain('"workExecution"')
      expect(body).not.toContain('mexericaLastTurn')
    }
    const refused = await read(outsider)

    expect(refused.status).toBeGreaterThanOrEqual(400)
    expect(refused.body).not.toContain('claude-opus-5-5')
    const elsewhere = await read(owner, randomBytes(12).toString('hex'))

    expect(elsewhere.status).toBeGreaterThanOrEqual(400)
    expect(elsewhere.body).not.toContain('claude-opus-5-5')
  })
})
