import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import { upsertConversationShell } from '@/lib/agent/db/conversations'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendConversationMessages } from '@/lib/agent/db/transcript-autonomous'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { entries } from '@/mexerica/notebooks/store'
import {
  inSuspectTurn,
  markSuspectTurn,
  ownerWroteAgain,
} from '@/mexerica/outside-check/suspect-turn'

import { insideProjectWall } from '../bot-wall'
import { confirmedDecisionLines } from '../decision-prompt'
import { decisionScope } from '../decision-store'
import { projectLimitOf } from '../held-limit'
import { mongoProjectStore, projects } from '../store'

import { citedTurnContext } from './context'
import { addProjectAgent } from './members'
import { createProjectAgentRoutes } from './routes'
import { sendToCited } from './send'
import { projectAgents, projectCited } from './store'
import { retireVisits } from './visit'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const oid = () => new ObjectId().toHexString()
const userId = oid()
const teamId = oid()
const projectId = randomUUID()
const botId = randomUUID()
const teo = randomUUID()
const scope = { userId, teamId, projectId }
let runs = 0
let during: (() => Promise<void>) | undefined

const conversation = (sessionId: string, more: Record<string, unknown>) =>
  agentConversations().insertOne({
    sessionId,
    userId,
    teamId,
    avatar: '05-rembrandt',
    generalAccess: 'none',
    agentRuntime: 'claude-code',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...more,
  } as never)

const send = (messageId: string = randomUUID()) =>
  sendToCited(scope, { messageId, text: 'Go', agentIds: [teo], alsoBot: false })

async function settled() {
  for (let tried = 0; tried < 100; tried++) {
    if (!(await projectCited().countDocuments({ projectId, state: 'running' }))) return
    await Bun.sleep(50)
  }
}

const replies = () =>
  agentMessages().countDocuments({ sessionId: botId, 'metadata.projectCited': true })

const visitId = async () =>
  (await agentConversations().findOne({ teamId, botTopicOf: teo }))!.sessionId

describe.skipIf(!enabled)('the limits of a cited Agent (MEP-2961)', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Team',
      ownerID: new ObjectId(userId),
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [{ userId: new ObjectId(userId), role: 'EDITOR', joinedAt: new Date() }],
    } as never)
    await projects().insertOne({
      _id: projectId,
      teamId,
      name: 'Harbor',
      folder: `harbor-${projectId}`,
      repos: [],
      instructions: '',
      visibility: 'private',
      memberIds: [],
      createdBy: userId,
      revision: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await conversation(botId, {
      title: 'Harbor',
      projectBotOf: projectId,
      mexericaProjectId: projectId,
    })
    await conversation(teo, { title: 'Teo' })
    await addProjectAgent(scope, teo)
    installTurnRunner({
      claimAgentRunOrEnqueue: async () => ({ mode: 'run', release: () => {}, carried: [] }),
      runAgentForTrigger: async (turn) => {
        runs++
        await during?.()
        await appendConversationMessages({
          sessionId: turn.sessionId,
          userId: turn.userId,
          teamId,
          messages: [
            turn.messages.at(-1) as never,
            { id: randomUUID(), role: 'assistant', parts: [{ type: 'text', text: 'done' }] },
          ],
        })

        return { status: 'completed' }
      },
    })
  })

  afterAll(async () => {
    resetTurnRunner()
    await projects().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId })
    await projectCited().deleteMany({ teamId })
    await projectAgents().deleteMany({ teamId })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  test('the same message sent twice at once is answered once', async () => {
    const messageId = randomUUID()

    await Promise.allSettled([send(messageId), send(messageId)])
    await settled()

    expect(runs).toBe(1)
    expect(await replies()).toBe(1)
  })

  test('the side conversation asks, though the Agent is on Full Access', async () => {
    await setSessionBypass(teo, userId, true)

    expect(await getSessionBypass(teo, userId)).toBe(true)
    expect(await getSessionBypass(await visitId(), userId)).toBe(false)
  })

  test('work opened from the side conversation keeps the project’s limit', async () => {
    const sessionId = randomUUID()

    await upsertConversationShell({
      sessionId,
      userId,
      teamId,
      parentSessionId: await visitId(),
      agentRuntime: 'claude-code',
      title: 'Work',
      firstMessage: '',
      source: 'app',
      locale: 'en-US',
    } as never)

    expect(await projectLimitOf(sessionId)).toBe(projectId)
    expect(await agentConversations().findOne({ sessionId })).toMatchObject({
      mexericaProjectId: projectId,
    })
    expect((await agentConversations().findOne({ sessionId }))?.projectBotId).toBeUndefined()
  })

  test('a held reply keeps the turn that first reads it asking', async () => {
    await setSessionBypass(botId, userId, true)
    await citedTurnContext(botId, userId)
    during = async () => markSuspectTurn(await visitId())
    await send()
    await settled()
    during = undefined
    expect(await inSuspectTurn(botId)).toBe(true)

    // The person writes to the project's own Agent next: its turn starts, then reads the reply.
    await ownerWroteAgain({ sessionId: botId, userId, humanTurn: true, signedIn: true }, [
      { id: randomUUID() },
    ])
    expect(await citedTurnContext(botId, userId)).toContain('agent-replies')
    expect(await inSuspectTurn(await visitId())).toBe(true)
    expect(await getSessionBypass(botId, userId)).toBe(false)
  })

  test('work below the side conversation acts on nothing outside it', async () => {
    const visit = await visitId()
    const work = (await agentConversations().findOne({ teamId, parentSessionId: visit }))!.sessionId

    for (const from of [visit, work]) {
      expect(await insideProjectWall(from, teo)).toBe(false)
      expect(await insideProjectWall(from, botId)).toBe(false)
    }
    expect(await insideProjectWall(visit, work)).toBe(true)
    expect(await insideProjectWall(work, visit)).toBe(true)
  })

  test('the side conversation gets confirmed decisions only while the project is its person’s alone', async () => {
    const sessionId = await visitId()
    const trusted = async (writers: string[]) => new Set(writers)
    const lines = async () =>
      (
        await confirmedDecisionLines(
          (await mongoProjectStore.get(teamId, projectId))!,
          { userId, sessionId, projectVisit: { projectId, visitId: sessionId } },
          trusted,
        )
      ).lines

    const { purged: _, sealed: __, ...scope } = decisionScope(teamId, projectId)

    await entries().insertOne({
      ...scope,
      _id: randomUUID(),
      text: 'Ship on Fridays',
      decisionSubject: 'shipping',
      decisionReason: 'agreed',
      version: 1,
      authorId: userId,
      editorId: userId,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)

    expect((await lines()).join()).toContain('Ship on Fridays')
    await projects().updateOne({ _id: projectId }, { $set: { visibility: 'team' } })
    expect(await lines()).toEqual([])
    await projects().updateOne({ _id: projectId }, { $set: { visibility: 'private' } })
    await entries().deleteMany({ ...decisionScope(teamId, projectId) })
  })

  test('only a person in the signed-in app reaches the routes', async () => {
    const asked = async (marks: Record<string, unknown>) => {
      const app = new Hono<{ Variables: Record<string, unknown> }>()

      app.use('*', async (c, next) => {
        for (const [key, value] of Object.entries({ teamId, userId, ...marks })) c.set(key, value)
        await next()
      })
      app.route('/', createProjectAgentRoutes(() => true) as never)
      app.onError((error, c) => c.text(error instanceof AppError ? error.code : String(error), 418))
      const response = await app.request(`/${projectId}/cited`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messageId: randomUUID(),
          text: 'x',
          agentIds: [teo],
          alsoBot: false,
        }),
      })

      return response.status === 204 ? 'ran' : response.text()
    }
    const before = runs

    for (const marks of [
      {},
      { cliToken: { kind: 'personal' } },
      { sessionId: 's', cliToken: { kind: 'personal' } },
      { sessionId: 's', cliToken: { kind: 'agent' } },
      { sessionId: 's', agentRun: {} },
    ])
      expect(await asked(marks)).toBe('project_people_only')
    expect(runs).toBe(before)
    // The app takes an answer with no content for a message sent, and clears its box.
    expect(await asked({ sessionId: 's' })).toBe('ran')
    await settled()
  })

  test('an Agent taken out while it answers: nothing is copied', async () => {
    const before = await replies()

    during = async () => {
      await projectAgents().deleteOne({ _id: `${projectId}:${teo}` })
      await retireVisits(teamId, projectId, teo)
    }
    await send()
    await settled()
    during = undefined

    expect(await replies()).toBe(before)
    expect(
      await agentConversations().countDocuments({
        teamId,
        botTopicOf: teo,
        archivedAt: { $exists: false },
      }),
    ).toBe(0)
  })
})
