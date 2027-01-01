// What an Agent writes with its person's access is not their request for the keys they keep for
// themselves (MEP-3041); what they had it do, a schedule or an automation still is.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { SCHEDULED_WORK_SENDER, systemSender } from '@/lib/agent/message-system-sender'
import { createReminder, reminders } from '@/lib/agent/reminders'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { items as vaultItems } from '@/lib/vault'

import { agentWroteWaiting, joinAgentWriting } from '../../chrome-extension/agent-wrote'
import { askMark, postMark, stampChromeAsk } from '../../chrome-extension/asker'
import { agentWrittenMark } from '../../own-request/agent-written'
import { withAskedBy } from '../../own-request/mark'
import { asAgent } from '../../reserved-bots/scope'
import { mongoProjectStore, projects } from '../store'

import { vaultGate } from './gate'
import { chooseVaultItems, vaultChoices } from './store'

import type { ProjectDoc } from '../schema'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const long = new Date('2026-01-01T00:00:00Z')
const token = { id: 't1', kind: 'agent' as const, name: 'Bot' }
const soon = () => new Date(Date.now() + 60_000).toISOString()

/** A request that comes with an Agent's credential. */
async function byAgent<T>(run: () => Promise<T>): Promise<T> {
  let result: T | undefined

  await asAgent(
    { req: { method: 'POST', path: '/agent/chat' }, set: () => undefined } as never,
    { observer: '', userId: ana, teamId },
    async () => {
      result = await run()
    },
  )

  return result!
}
const typed = (source: MessageMetadata['source'] = 'nuphos') => createMessageMetadata(ana, source)
const written = (cli?: typeof token) =>
  byAgent(() => createMessageMetadata(ana, 'nuphos', undefined, cli as never))

describe.skipIf(!database)('Projects • keys kept for oneself and what an Agent writes', () => {
  let loja: ProjectDoc

  async function talk(over: object = {}) {
    const sessionId = randomUUID()

    await agentConversations().insertOne({
      sessionId,
      teamId,
      userId: ana,
      generalAccess: 'none',
      mexericaProjectId: loja._id,
      ...over,
    } as never)

    return sessionId
  }
  async function begin(sessionId: string, metadata?: unknown, resumed = false) {
    const turnKey = randomUUID()

    await agentConversations().updateOne(
      { sessionId },
      { $set: { claudeCodePreviewContext: { activeTurnKey: turnKey } } },
    )
    await stampChromeAsk(
      { sessionId, teamId, turnKey, userId: ana, resumed },
      (metadata ? [{ metadata }] : []) as never,
    )

    return { sessionId, turnKey }
  }
  const opens = async ({ sessionId }: { sessionId: string }) =>
    (
      await (await vaultGate({ userId: ana, teamId, sessionId }))!.items([
        { owner: ana, item: 'LOJA' },
      ])
    )[0]
  /** What another Agent is sent from a turn. */
  const handed = async (sessionId: string) => ({
    version: 1,
    source: 'agent.thread',
    sender: { type: 'agent', id: sessionId, displayName: 'x' },
    sourceSessionId: sessionId,
    sentAt: new Date().toISOString(),
    ...(await askMark({ userId: ana, sessionId })),
  })
  const reminded = async (over: object) => {
    const { reminder } = await createReminder({
      userId: ana,
      teamId,
      kind: 'task',
      text: 'abra a chave',
      dueAt: soon(),
      ...over,
    })

    return systemSender(SCHEDULED_WORK_SENDER + reminder._id.toHexString(), 'x')
  }
  const answered = (by: object = {}) => ({
    ...withAskedBy(systemSender('nuphos:decision', 'x'), ana),
    ...by,
  })
  /** A turn a post in a chat of the person's woke. */
  const inChat = async (metadata: object) => {
    const chat = await talk({ mexericaProjectId: undefined, kind: 'channel' })

    await agentMessages().insertOne({
      sessionId: chat,
      userId: ana,
      index: 0,
      messageId: randomUUID(),
      role: 'user',
      parts: [],
      metadata,
    } as never)

    return begin(await talk(), { ...systemSender(`channel:${chat}`, 'x'), postsFrom: 0 })
  }

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    await users().insertOne({
      _id: new ObjectId(ana),
      name: 'Ana',
      email: `${ana}@example.invalid`,
      createdAt: long,
    } as never)
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Loja',
      ownerID: new ObjectId(ana),
      createdAt: long,
      updatedAt: long,
      members: [{ userId: new ObjectId(ana), role: 'EDITOR', joinedAt: long }],
    } as never)
  })
  const clean = () =>
    Promise.all([
      vaultChoices().deleteMany({}),
      projects().deleteMany({ teamId }),
      agentConversations().deleteMany({ teamId }),
      agentMessages().deleteMany({ userId: ana }),
      reminders().deleteMany({ teamId }),
      vaultItems().deleteMany({ userId: ana }),
    ])

  beforeEach(async () => {
    await clean()
    loja = {
      _id: randomUUID(),
      teamId,
      name: 'Loja',
      folder: 'loja',
      repos: [],
      instructions: '',
      visibility: 'private',
      memberIds: [],
      createdBy: ana,
      revision: 1,
      createdAt: long,
      updatedAt: long,
    }
    await mongoProjectStore.insert(loja)
    const key = randomUUID()

    await vaultItems().insertOne({
      _id: key,
      userId: ana,
      name: 'LOJA',
      ciphertext: 'x',
      keys: [],
      createdAt: long,
      updatedAt: long,
    })
    await chooseVaultItems({ teamId, projectId: loja._id, userId: ana }, [key])
  })
  afterAll(async () => {
    await clean()
    await users().deleteOne({ _id: new ObjectId(ana) })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  const agents: [string, () => Promise<{ sessionId: string }>][] = [
    ['an Agent token', async () => begin(await talk(), await written(token))],
    ['the token of a run', async () => begin(await talk(), await written())],
    [
      'an Agent token, before messages were marked',
      async () =>
        begin(await talk(), await createMessageMetadata(ana, 'nuphos', undefined, token as never)),
    ],
    [
      'into the turn of the person',
      async () => {
        const turn = await begin(await talk(), await typed())

        await joinAgentWriting(turn.sessionId, turn.turnKey, await written())

        return turn
      },
    ],
    [
      'work handed on through two Agents',
      async () => {
        const first = await begin(await talk(), await written())
        const second = await begin(await talk(), await handed(first.sessionId))

        return begin(await talk(), await handed(second.sessionId))
      },
    ],
    [
      'work asked for from the chat of another Agent',
      async () => {
        const origin = await begin(await talk(), await written())
        const giver = await begin(await talk(), await typed())

        return begin(await talk(), {
          ...(await handed(giver.sessionId)),
          askedFrom: { sessionId: origin.sessionId, at: new Date().toISOString() },
        })
      },
    ],
    [
      'a reminder it makes as the person',
      async () => {
        const sessionId = await talk()

        return begin(sessionId, await byAgent(() => reminded({ sessionId })))
      },
    ],
    [
      'a reminder made in a turn it opened',
      async () => {
        const { sessionId } = await begin(await talk(), await written())

        return begin(sessionId, await reminded({ callerSessionId: sessionId }))
      },
    ],
    [
      'an answer to a question, as the person',
      async () => {
        const { sessionId } = await begin(await talk(), await typed())

        return begin(sessionId, await byAgent(async () => answered(agentWrittenMark())))
      },
    ],
    [
      'a post of its turn in a chat of the person',
      async () => {
        const { sessionId } = await begin(await talk(), await written())

        return inChat({
          ...(await handed(sessionId)),
          ...(await postMark(sessionId, false)),
        })
      },
    ],
    [
      'a turn that goes on with what it asked',
      async () => {
        const { sessionId } = await begin(await talk(), await written())

        return begin(sessionId, undefined, true)
      },
    ],
  ]

  test.each(agents)('refused: %s', async (_name, turn) => {
    expect(await opens(await turn())).toBe(false)
  })

  const people: [string, () => Promise<{ sessionId: string }>][] = [
    ['a message in the app', async () => begin(await talk(), await typed())],
    ['a message from their WhatsApp', async () => begin(await talk(), await typed('whatsapp'))],
    [
      'the next message, after one an Agent wrote',
      async () => {
        const { sessionId } = await begin(await talk(), await written())

        return begin(sessionId, await typed())
      },
    ],
    [
      'work handed on through two Agents',
      async () => {
        const first = await begin(await talk(), await typed())
        const second = await begin(await talk(), await handed(first.sessionId))

        return begin(await talk(), await handed(second.sessionId))
      },
    ],
    [
      'a reminder they made',
      async () => {
        const sessionId = await talk()

        return begin(sessionId, await reminded({ sessionId }))
      },
    ],
    [
      'a reminder their Agent made with its own tool, in their turn',
      async () => {
        const { sessionId } = await begin(await talk(), await typed())

        return begin(sessionId, await byAgent(() => reminded({ callerSessionId: sessionId })))
      },
    ],
    [
      'a step of a workflow they started, in a conversation an Agent wrote in before',
      async () => {
        const { sessionId } = await begin(await talk(), await written())

        return begin(
          sessionId,
          await reminded({ callerSessionId: sessionId, kind: 'alarm', agentWritten: false }),
        )
      },
    ],
    [
      'an automation of theirs, after a turn an Agent opened',
      async () => {
        const { sessionId } = await begin(await talk(), await written())

        return begin(sessionId, withAskedBy(systemSender('trigger:1', 'x'), ana))
      },
    ],
    [
      'their answer to a question',
      async () => {
        const { sessionId } = await begin(await talk(), await typed())

        return begin(sessionId, answered())
      },
    ],
    ['a post of theirs in a chat of their own', async () => inChat(await typed())],
    [
      'a turn that goes on with what they asked',
      async () => {
        const { sessionId } = await begin(await talk(), await typed())

        return begin(sessionId, undefined, true)
      },
    ],
  ]

  test.each(people)('goes on: %s', async (_name, turn) => {
    expect(await opens(await turn())).toBe(true)
  })

  test('a waiting message keeps who wrote it when the person sends it in', async () => {
    const waiting = async (metadata: unknown) =>
      agentWroteWaiting({ chat: { message: { metadata } } })

    expect(await waiting(await written())).toBe(true)
    expect(await waiting(await typed())).toBe(false)
    expect(agentWroteWaiting(null)).toBe(false)
  })
})
