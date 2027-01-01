import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { reattachNext } from './calm-shutdown/next-loss'
import { noteLineBack, sweepDroppedLines } from './local-turn-disconnect'

import type { TeamPreviewClient, TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const teamId = `line-dropped-${randomUUID()}`
const transport = {} as TeamPreviewClient
const MINUTE = 60_000

/** A turn of a local Agent in progress, handed to whoever reaches its computer again. */
async function working(extra: Partial<TeamSession> = {}, context: object = {}) {
  const sessionId = randomUUID()
  const turnKey = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId: 'ana',
    title: 'Pães da semana',
    firstMessage: 'Pães',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    claudeCodePreviewContext: { handedOffTurnKey: turnKey, ...context },
  } as never)
  const session = {
    conversationId: sessionId,
    teamId,
    client: transport,
    endpoint: { local: { userId: 'ana', deviceId: 'mac' } },
    activeTurn: { cancelled: false },
    ...extra,
  } as unknown as TeamSession

  return { session, sessionId, turnKey }
}

const notices = async (sessionId: string) =>
  (await agentMessages().find({ sessionId }).toArray()).map(({ messageId }) => messageId)
const onRecord = async (sessionId: string) =>
  Boolean((await agentConversations().findOne({ sessionId }))?.mexericaLineDropped)
const after = (minutes: number) => sweepDroppedLines(Date.now() + minutes * MINUTE)

/** The line drops and the computer is not back: the attempt goes on waiting for it. */
async function drop(session: TeamSession) {
  void reattachNext(session, transport, () => new Promise(() => {}))
  await Bun.sleep(100)
}

const enabled = Boolean(process.env.TEST_MONGODB_URI)

beforeAll(async () => {
  if (enabled) await connectDb()
})
afterEach(async () => {
  if (!enabled) return
  await agentConversations().deleteMany({ teamId })
  await agentMessages().deleteMany({ userId: 'ana' })
})
afterAll(async () => {
  if (enabled) await closeDb()
})

test.skipIf(!enabled)(
  'a computer back in time leaves no notice, whichever server it answers',
  async () => {
    const here = await working()
    const elsewhere = await working()

    await reattachNext(here.session, transport, () => Promise.resolve(true))
    await Bun.sleep(200)
    await drop(elsewhere.session)
    expect(await onRecord(elsewhere.sessionId)).toBe(true)
    await noteLineBack(elsewhere.sessionId, teamId)
    await after(5)

    for (const { sessionId } of [here, elsewhere]) {
      expect(await onRecord(sessionId)).toBe(false)
      expect(await notices(sessionId)).toEqual([])
    }
  },
)

test.skipIf(!enabled)('a computer that stays away is told once, after the wait', async () => {
  const { session, sessionId, turnKey } = await working()

  await drop(session)
  await after(1)
  expect(await notices(sessionId)).toEqual([])
  await Promise.all([after(3), after(3)])
  await after(4)
  expect(await notices(sessionId)).toEqual([`local-turn-disconnect:${turnKey}`])
  expect(await onRecord(sessionId)).toBe(false)
})

test.skipIf(!enabled)('an Agent found gone is told too', async () => {
  const { session, sessionId } = await working({ innerSessionLost: true })

  await reattachNext(session, transport, () => Promise.resolve(true))
  await Bun.sleep(200)
  await after(3)
  expect(await notices(sessionId)).toHaveLength(1)
})

test.skipIf(!enabled)(
  'nothing is told of an idle chat, a turn that ended or an old record',
  async () => {
    const idle = await working({ activeTurn: undefined })
    const ended = await working({}, { handedOffTurnKey: undefined })
    const old = await working()

    for (const { session } of [idle, ended, old]) await drop(session)
    expect(await onRecord(idle.sessionId)).toBe(false)
    await agentConversations().updateOne(
      { sessionId: old.sessionId },
      { $set: { mexericaLineDropped: { at: new Date(Date.now() - 2 * 60 * MINUTE) } } },
    )
    await after(3)
    for (const { sessionId } of [idle, ended, old]) {
      expect(await notices(sessionId)).toEqual([])
      expect(await onRecord(sessionId)).toBe(false)
    }
  },
)
