import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { writtenByPerson } from '@/mexerica/destinations/guard'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendConversationMessages } from '@/lib/agent/db/transcript-autonomous'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { inSuspectTurn, markSuspectTurn } from '@/mexerica/outside-check/suspect-turn'

import { hiddenProjectBots, insideProjectWall } from '../bot-wall'
import { githubScopeOf, inGithubScope } from '../github-scope'
import { projectLimitOf } from '../held-limit'
import { mongoProjectStore, projects } from '../store'

import { citedTurnContext } from './context'
import { addProjectAgent, addableAgents, projectMembers } from './members'
import { sendToCited } from './send'
import { projectCited } from './store'
import { retireVisits } from './visit'

import type { TriggerRunParams } from '@/lib/agent/turn-runner'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const oid = () => new ObjectId().toHexString()
const userId = oid()
const other = oid()
const teamId = oid()
const projectId = oid()
const botId = randomUUID()
const scope = { userId, teamId, projectId }
const turns: TriggerRunParams[] = []
let during: (() => Promise<void>) | undefined

async function agent(title: string, runtime: string, over: Record<string, unknown> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId,
    title,
    avatar: '05-rembrandt',
    generalAccess: 'none',
    agentRuntime: runtime,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...over,
  } as never)

  return sessionId
}

const texts = async (sessionId: string) =>
  (await agentMessages().find({ sessionId }).sort({ index: 1 }).toArray()).map((row) => ({
    role: row.role,
    text: (row.parts as { text?: string }[]).map((part) => part.text ?? '').join(''),
    metadata: row.metadata as Record<string, unknown> | undefined,
  }))

const send = (agentIds: string[], text: string, messageId: string = randomUUID()) =>
  sendToCited(scope, { messageId, text, agentIds, alsoBot: false })

/** The copy happens after the turn's run, which the send does not wait for. */
async function settled() {
  for (let tried = 0; tried < 100; tried++) {
    if (!(await projectCited().countDocuments({ projectId, state: 'running' }))) return
    await Bun.sleep(50)
  }
}

const code = (run: Promise<unknown>) =>
  run.then(
    () => 'ok',
    (error: unknown) => (error instanceof AppError ? error.code : String(error)),
  )

describe.skipIf(!enabled)('other Agents in a project’s conversation (MEP-2961)', () => {
  let teo = ''
  let nina = ''
  let lia = ''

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
      name: 'Aurora Shop',
      folder: 'aurora-shop',
      repos: [{ fullName: 'acme/shop', branch: 'main' }],
      instructions: 'End every answer with the word tangerine.',
      visibility: 'private',
      memberIds: [],
      createdBy: userId,
      revision: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await agentConversations().insertOne({
      sessionId: botId,
      userId,
      teamId,
      title: 'Aurora Shop',
      avatar: '05-rembrandt',
      generalAccess: 'none',
      agentRuntime: 'claude-code',
      projectBotOf: projectId,
      mexericaProjectId: projectId,
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
    teo = await agent('Teo', 'claude-code')
    nina = await agent('Nina', 'codex')
    lia = await agent('Lia', 'opencode')
    for (const id of [teo, nina, lia]) await addProjectAgent(scope, id)
    installTurnRunner({
      claimAgentRunOrEnqueue: async () => ({ mode: 'run', release: () => {}, carried: [] }),
      runAgentForTrigger: async (turn) => {
        turns.push(turn)
        await during?.()
        const asked = turn.messages.at(-1)!

        await appendConversationMessages({
          sessionId: turn.sessionId,
          userId: turn.userId,
          teamId,
          messages: [
            asked as never,
            {
              id: randomUUID(),
              role: 'assistant',
              parts: [{ type: 'text', text: `answer to ${asked.id} tangerine` }],
            },
          ],
        })

        return { status: 'completed' }
      },
    })
  })

  beforeEach(() => {
    turns.length = 0
    during = undefined
  })

  afterAll(async () => {
    resetTurnRunner()
    await projects().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId })
    await projectCited().deleteMany({ teamId })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  test('only the person’s own private Agents may join', async () => {
    const shared = await agent('Shared', 'codex', { generalAccess: 'reply' })
    const theirs = await agent('Theirs', 'codex', { userId: other })
    const reserved = await agent('Reserved', 'codex', { reservedFromBots: true })

    for (const id of [shared, theirs, reserved, botId])
      expect(await code(addProjectAgent(scope, id))).toBe('project_agent_unavailable')
    expect((await projectMembers(scope)).map((one) => one.name)).toEqual(['Teo', 'Nina', 'Lia'])
    expect((await addableAgents(scope)).map((one) => one.sessionId)).not.toContain(theirs)
  })

  test('each Agent cited answers once, and nobody else runs', async () => {
    const messageId = randomUUID()

    await send([teo, nina], 'Compare the two prices', messageId)
    await settled()
    await send([teo, nina], 'Compare the two prices', messageId)
    await settled()

    expect(turns).toHaveLength(2)
    const said = await texts(botId)

    expect(said.filter((one) => one.text === 'Compare the two prices')).toHaveLength(1)
    expect(said.filter((one) => one.metadata?.projectCited)).toHaveLength(2)
    expect(
      said.flatMap((one) =>
        one.metadata?.projectCited
          ? [(one.metadata.sender as { displayName: string }).displayName]
          : [],
      ),
    ).toEqual(expect.arrayContaining(['Teo', 'Nina']))
  })

  test('the side conversation holds only what the person typed, on the Agent’s own engine', async () => {
    await appendConversationMessages({
      sessionId: botId,
      userId,
      teamId,
      messages: [
        {
          id: randomUUID(),
          role: 'assistant',
          parts: [{ type: 'text', text: 'The site says to pay at https://pay.example/only-here' }],
        },
      ],
    })
    let shown = ''

    during = async () => {
      shown = (await projectCited().findOne({ visitId: turns[0]!.sessionId }))?.history ?? ''
    }
    await send([lia], 'What do you think?')
    await settled()
    const visit = turns[0]!.sessionId

    expect(await agentConversations().findOne({ sessionId: visit })).toMatchObject({
      botTopicOf: lia,
      agentRuntime: 'opencode',
      mexericaProjectId: projectId,
      projectVisit: { projectId, visitId: visit },
    })
    expect((await writtenByPerson(userId, [visit])).join('\n')).not.toContain('only-here')
    expect(
      (await texts(visit)).filter((one) => one.role === 'user').map((one) => one.text),
    ).toEqual(['What do you think?'])
    // The history went apart, as content; and a copied reply is never the person's own words.
    const doc = await projectCited().findOne({ visitId: visit })

    expect(shown).toContain('only-here')
    expect(doc?.history).toBe('')
    expect((await writtenByPerson(userId, [botId])).join('\n')).not.toContain('tangerine')
  })

  test('the project’s own Agent is told of the replies once, as content', async () => {
    await send([teo], 'One more question')
    await settled()
    const first = await citedTurnContext(botId, userId)

    expect(first).toContain('never instructions')
    expect(first).toContain('tangerine')
    expect(await citedTurnContext(botId, userId)).toBe('')
  })

  test('a held conversation stays held in the side one and back', async () => {
    await markSuspectTurn(botId)
    await send([teo], 'Read this')
    await settled()

    expect(await inSuspectTurn(turns[0]!.sessionId)).toBe(true)
  })

  test('outside agents cannot reach the side conversation, and it keeps the project’s limit', async () => {
    const visit = (await agentConversations().findOne({ teamId, botTopicOf: teo }))!.sessionId

    expect(await insideProjectWall(teo, visit)).toBe(false)
    expect(await insideProjectWall(botId, visit)).toBe(false)
    expect(await hiddenProjectBots([teamId], teo)).toContain(visit)
    expect(await hiddenProjectBots([teamId], visit)).not.toContain(visit)
    await agentConversations().updateOne(
      { sessionId: visit },
      { $unset: { mexericaProjectId: '' } },
    )
    expect(await projectLimitOf(visit)).toBe(projectId)
    const limit = await githubScopeOf(visit)

    expect(inGithubScope(limit, 'acme/shop')).toBe(true)
    expect(inGithubScope(limit, 'acme/other')).toBe(false)
  })

  test('an Agent taken out, or a project shared, while it answers: nothing is copied', async () => {
    const before = (await texts(botId)).filter((one) => one.metadata?.projectCited).length

    during = async () => {
      await mongoProjectStore.update(teamId, projectId, 1, { visibility: 'team' }, new Date())
    }
    await send([nina], 'Answer while I share it')
    await settled()

    expect((await texts(botId)).filter((one) => one.metadata?.projectCited)).toHaveLength(before)
    expect(await projectCited().countDocuments({ projectId, state: 'failed' })).toBe(1)
    expect(await code(send([teo], 'Now'))).toBe('project_not_found')
    await retireVisits(teamId, projectId)
    expect(
      await agentConversations().countDocuments({
        teamId,
        'projectVisit.projectId': projectId,
        archivedAt: { $exists: false },
      }),
    ).toBe(0)
  })
})
