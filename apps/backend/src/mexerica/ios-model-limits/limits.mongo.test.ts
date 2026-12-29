// The two ways the iPhone starts an agent without sending a chat message. Runs when
// TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { mountRelayRoutes } from '@/mexerica/voice/relay/socket'
import { memoryDeps } from '@/mexerica/voice/test-doubles'
import { registerTriggerItemRoutes } from '@/routes/agent-triggers/items'

import type { AuthVariables } from '@/middleware/auth'

const userId = new ObjectId().toHexString()
const was = config.mexericaIosModelLimits
const app = new Hono<{ Variables: AuthVariables }>().onError(errorHandler)

app.use('*', async (c, next) => {
  c.set('userId', userId)
  await next()
})
registerTriggerItemRoutes(app)
mountRelayRoutes(
  app,
  {
    enabled: true,
    realtime: true,
    realtimeProviders: ['openai'],
    tts: false,
    stt: false,
    maxCallSeconds: 1800,
    silenceSeconds: 60,
    silenceMaxSeconds: 300,
    maxCalls: 20,
    maxCallsPerPerson: 1,
  },
  Object.assign(memoryDeps({ deletionPending: () => Promise.resolve(false) }), {
    relay: { conversation: () => Promise.resolve({}), shuttingDown: () => false },
  }),
)

async function post(path: string, client: string, body: object) {
  const response = await app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-atlas-client': client },
    body: JSON.stringify(body),
  })

  return ((await response.json()) as { error?: { code?: string } }).error?.code
}

async function conversation(model: string) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId,
    title: 'Chat',
    firstMessage: '',
    messageCount: 0,
    initialSessionConfig: { model },
    createdAt: new Date(),
    lastActiveAt: new Date(),
  } as never)

  return sessionId
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a model that stays out of the iPhone', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    config.mexericaIosModelLimits = was
    await agentConversations().deleteMany({ userId })
    await agentTriggers().deleteMany({ userId })
    await closeDb()
  })

  test('is refused to a call and to an automation run by hand, there only', async () => {
    const sessionId = await conversation('some-provider/x-uncensored')
    const _id = new ObjectId()

    await agentTriggers().insertOne({
      _id,
      userId,
      name: 'Daily',
      triggerType: 'webhook',
      messageTemplate: 'Go',
      targetSessionId: sessionId,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    const call = (client: string) =>
      post('/relay/calls', client, { sessionId, provider: 'openai', language: 'pt-BR' })

    config.mexericaIosModelLimits = true
    expect(await call('nuphos-ios/1')).toBe('model_not_on_ios')
    expect(await post(`/${_id.toHexString()}/test-fire`, 'nuphos-ios/1', {})).toBe(
      'model_not_on_ios',
    )
    // Past the check: this person saved no voice key.
    expect(await call('nuphos-android/1')).toBe('voice_key_missing')
    config.mexericaIosModelLimits = false
    expect(await call('nuphos-ios/1')).toBe('voice_key_missing')
  })
})
