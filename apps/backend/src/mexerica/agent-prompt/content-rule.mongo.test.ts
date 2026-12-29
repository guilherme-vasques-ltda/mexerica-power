// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set. It checks
// that the rule arrives, never what a model answers: no explicit content is asked for or written.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { buildPreviewSystemPrompt } from '@/lib/claude-code-preview/preview-prompt'
import { closeDb, connectDb } from '@/lib/db'
import { instructionsUpdate } from '@/lib/instructions/prompt'

import { CONTENT_RULE } from './content-rule'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const was = config.mexericaAgentContentRule
const kinds = {
  bot: { avatar: '07-ada', title: 'Helper', instructions: 'Be kind.' },
  chat: {},
  task: { parentSessionId: randomUUID() },
  berga: { metadata: { source: 'agent.berga' }, title: 'Berga' },
}

async function conversation(fields: Record<string, unknown>) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId,
    title: 'Chat',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...fields,
  })

  return sessionId
}

const times = (text: string) => text.split(CONTENT_RULE).length - 1

describe.skipIf(!process.env.TEST_MONGODB_URI)('the content rule', () => {
  beforeAll(connectDb)
  afterEach(() => {
    config.mexericaAgentContentRule = was
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  for (const [kind, fields] of Object.entries(kinds))
    for (const variant of [
      { provider: 'claude-code' as const },
      { provider: 'codex' as const },
      { provider: 'mexerica-engine' as const },
      { provider: 'claude-code' as const, coordinationOnly: true },
    ])
      test(`${kind}, ${JSON.stringify(variant)}: once when on, absent when off`, async () => {
        const args = {
          userId,
          teamId,
          sessionId: await conversation(fields),
          locale: 'pt-BR',
          ...variant,
        }

        config.mexericaAgentContentRule = true
        expect(times(await buildPreviewSystemPrompt(args))).toBe(1)
        config.mexericaAgentContentRule = false
        expect(times(await buildPreviewSystemPrompt(args))).toBe(0)
      })

  test('an open conversation is told on its next turn, once, and told again when it is off', async () => {
    const sessionId = await conversation(kinds.bot)
    const turn = () => instructionsUpdate(teamId, userId, sessionId, false)

    config.mexericaAgentContentRule = false
    await (await turn()).given()
    config.mexericaAgentContentRule = true
    const told = await turn()

    expect(told.text).toContain('sexually explicit')
    await told.given()
    expect((await turn()).text).toBe('')
    config.mexericaAgentContentRule = false
    const back = await turn()

    expect(back.text).toContain('Be kind.')
    expect(back.text).not.toContain('sexually explicit')
    // Named among what this version replaces, or the open conversation would keep the old one.
    expect(back.text).toContain('<nuphos_content_rule>')
  })

  test('leaves health, education, news and safety open', () => {
    expect(CONTENT_RULE).toContain('Health, education, news and safety topics are fine')
  })
})
