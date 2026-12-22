// Every write of standing instructions refuses a key or token, without repeating it.
import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { importOperations } from '@/lib/agent/bot-import/operations'
import { updateBotSelf } from '@/lib/agent/db/maintenance'
import { errorHandler } from '@/lib/errors'
import { findEmbeddedSecret } from '@/lib/secrets/scan'
import { useModels } from '@/lib/test/doubles/models'
import { createFakeInstructionsCollection } from '@/lib/test/fake-instructions-collection'
import { createBotTopic } from '@/mexerica/bot-topics/store'
import { scanSkill } from '@/mexerica/skill-validation/scan'

import type { NuphosTeamRole } from '@/lib/identity'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'

// Built at run time so no key-shaped literal sits in the repository.
const filler = (length: number) => 'aB3dE5gH7jK9mN2pQ4sT6vW8'.repeat(5).slice(0, length)
const KEYS = {
  openaiProject: `sk-proj-${filler(64)}`,
  openaiService: `sk-svcacct-${filler(64)}`,
  anthropic: `sk-ant-api03-${filler(93)}AA`,
  google: `AIza${filler(35)}`,
  aws: ['AKIA', 'IOSFODNN7QWERTYU'].join(''),
  github: `ghp_${filler(36)}`,
  githubFineGrained: `github_pat_${filler(22)}_${filler(59)}`,
  slack: `xoxb-123456789012-1234567890123-${filler(24)}`,
  jwt: `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.${filler(43)}`,
  bearer: `Authorization: Bearer ${filler(40)}`,
  pem: ['-----BEGIN', 'PRIVATE KEY-----'].join(' '),
}
const secret = KEYS.openaiProject
const text = `Publish the report with ${secret} every Friday.`
const refused = { status: 422, code: 'secret_not_allowed' }

const TEAM_ID = new ObjectId().toHexString()
const collection = createFakeInstructionsCollection()
let role: NuphosTeamRole = 'ADMINISTRATOR'

useModels({ agentInstructions: () => collection })

const { instructionsRoutes } = await import('@/routes/instructions')
const app = new Hono<{ Variables: TeamAuthVariables & ConversationTeamAuthVariables }>()

app.use('*', async (c, next) => {
  c.set('teamId', TEAM_ID)
  c.set('userId', 'person')
  c.set('teamRole', role)
  await next()
})
app.route('/', instructionsRoutes)
app.onError(errorHandler)

const send = (method: 'POST' | 'PATCH', path: string, body: object, headers = {}) =>
  app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  collection.reset()
  role = 'ADMINISTRATOR'
})

describe('what counts as a secret', () => {
  test.each(Object.entries(KEYS))('%s is found', async (_name, key) => {
    expect(await findEmbeddedSecret(`Use ${key} here.`)).not.toBeNull()
  })

  test('talking about keys is not one', async () => {
    const prose = [
      'Never paste sk- or AIza keys here; the Bearer token lives in the Vault.',
      'Send it as Authorization: Bearer YOUR_ACCESS_TOKEN_GOES_HERE.',
      'Set OPENAI_API_KEY=$OPENAI_API_KEY before running task-project-board-v2.',
      'See commit 1f3c9a7b2d4e6f8091a2b3c4d5e6f708192a3b4c.',
    ]

    for (const line of prose) expect(await findEmbeddedSecret(line)).toBeNull()
  })
})

describe('team and personal instructions', () => {
  test.each(['team', 'personal'])('a %s one with a key is not saved', async (scope) => {
    for (const body of [
      { scope, title: 'Reports', content: text },
      { scope, title: secret, content: 'Publish on Fridays.' },
    ]) {
      const response = await send('POST', '/', body)

      expect(response.status).toBe(422)
      const answer = await response.text()

      expect(answer).toContain('secret_not_allowed')
      expect(answer).not.toContain(secret)
    }
    expect(collection.docs).toHaveLength(0)
  })

  test('an edit that brings a key leaves the saved text as it was', async () => {
    const created = await send('POST', '/', { scope: 'team', title: 'Reports', content: 'Weekly.' })
    const { id } = (await created.json()) as { id: string }

    expect((await send('PATCH', `/${id}`, { content: text })).status).toBe(422)
    expect((await send('PATCH', `/${id}`, { title: secret })).status).toBe(422)
    expect(collection.docs[0]).toMatchObject({ title: 'Reports', content: 'Weekly.' })
  })

  test('one saved before the check can still be turned off or rewritten', async () => {
    const created = await send('POST', '/', { scope: 'team', title: 'Old', content: 'Weekly.' })
    const { id } = (await created.json()) as { id: string }

    collection.docs[0]!.content = text
    expect((await send('PATCH', `/${id}`, { enabled: false, content: text })).status).toBe(200)
    expect((await send('PATCH', `/${id}`, { content: 'Weekly, no key.' })).status).toBe(200)
  })

  test('someone who may not write is refused for that, whatever the text', async () => {
    role = 'VIEWER'

    expect((await send('POST', '/', { scope: 'team', title: 't', content: text })).status).toBe(403)
  })

  test('the refusal is written in the language the app uses', async () => {
    const response = await send(
      'POST',
      '/',
      { scope: 'team', title: 't', content: text },
      { 'X-Atlas-Locale': 'pt-BR' },
    )

    expect(await response.text()).toContain('guarde no Cofre')
  })
})

describe('other writes of instructions', () => {
  test("a Bot's own instructions", async () => {
    await expect(
      updateBotSelf('bot', 'person', TEAM_ID, { instructions: text }),
    ).rejects.toMatchObject(refused)
  })

  test("a topic's instructions", async () => {
    const bot = { sessionId: 'bot', userId: 'person', teamId: TEAM_ID }

    await expect(
      createBotTopic(bot as Parameters<typeof createBotTopic>[0], { instructions: text }),
    ).rejects.toMatchObject(refused)
  })

  test("an imported Bot's instructions, before the Bot is made", async () => {
    type Operations = ReturnType<typeof importOperations>
    const operations = importOperations(
      { agentRuntime: 'claude-code' } as Parameters<typeof importOperations>[0],
      { files: new Map() } as Parameters<typeof importOperations>[1],
      () => Promise.resolve(),
      false,
    )

    await expect(
      operations.bot(
        { instructions: text } as Parameters<Operations['bot']>[0],
        { sessionId: 'new' } as Parameters<Operations['bot']>[1],
        false,
      ),
    ).rejects.toMatchObject(refused)
  })

  test('a skill being sent is blocked without the key in the answer', async () => {
    const scan = await scanSkill(new Map([['SKILL.md', Buffer.from(text)]]))

    expect(scan).toMatchObject({ outcome: 'block', reason: 'secret' })
    expect(JSON.stringify(scan)).not.toContain(secret)
  })
})
