// Full Access in a job another conversation delegated: what sends work out for good still asks, on the
// way a chat takes. Real MongoDB: runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations } from '@/lib/agent/db/shared'
import { bridgeDeps } from '@/lib/claude-code-preview/openab-permission-bridge'
import { closeDb, connectDb } from '@/lib/db'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'

const [team, owner] = [new ObjectId().toHexString(), new ObjectId().toHexString()]
const [job, own] = [`job-${team}`, `own-${team}`]

/** How many cards the person gets for this command, and whether it ran without one. */
async function run(conversationId: string, command: string) {
  let cards = 0
  const { outcome } = await permissionAfterPluginRead(
    {
      userId: owner,
      conversationId,
      run: { deadlineAt: Date.now() + 60_000, trace: { route: 'agent.thread' } },
      request: {
        sessionId: 'session',
        toolCall: {
          toolCallId: crypto.randomUUID(),
          title: command,
          kind: 'execute',
          rawInput: { command },
        },
        options: [
          { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'no', name: 'Reject', kind: 'reject_once' },
        ],
      },
      emit: () => {},
      handleTool: () => {},
    },
    {
      // The chat's own, with nobody answering the card.
      bridge: {
        ...bridgeDeps,
        registerWait: async (wait) => {
          cards++

          return { ...wait, waitId: 'wait', createdAt: 1 }
        },
        awaitDecision: async () => ({ timedOut: true }),
      },
    },
  )

  return { ran: 'optionId' in outcome && outcome.optionId === 'once', cards }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Full Access in a delegated job', () => {
  beforeAll(async () => {
    await connectDb()
    const now = new Date()

    await agentConversations().insertMany(
      [job, own].map((sessionId) => ({
        _id: new ObjectId(),
        sessionId,
        userId: owner,
        teamId: team,
        title: '',
        ...(sessionId === job ? { metadata: { source: 'agent.thread' } } : {}),
        createdAt: now,
        updatedAt: now,
      })) as never[],
    )
    for (const id of [job, own]) await setSessionBypass(id, owner, true)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: team })
    await closeDb()
  })

  test.each(['gh pr merge 12 --merge', 'npm publish', 'git push origin main'])(
    '%s asks there, and only there',
    async (command) => {
      expect(await run(job, command)).toEqual({ ran: false, cards: 1 })
      expect(await run(own, command)).toEqual({ ran: true, cards: 0 })
    },
  )

  test.each(['git push origin my-branch', 'gh pr create --fill', 'bun test', 'git status'])(
    '%s runs without a card',
    async (command) => {
      expect(await run(job, command)).toEqual({ ran: true, cards: 0 })
    },
  )
})
