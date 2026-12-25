import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import { BOT_VOICE_IDS_MAX, ownedBot } from './bot-voice-routes'
import { createMexericaVoiceRoutes } from './routes'
import { memoryDeps, READ_ALOUD_KEPT } from './test-doubles'

import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AgentConversation } from '@/lib/agent/db'

useReservedBoundary(noReservedBots)

const id = () => new ObjectId().toHexString()
const MAKER = id()
const TEAMMATE = id()
const STRANGER = id()
const TEAM = id()
const OTHER_TEAM = id()
const BOT = 'bot-voice-fixture'
const CHAT = 'chat-voice-fixture'
const FAR_BOT = 'far-bot-voice-fixture'
const conversations: Record<string, AgentConversation> = {
  [BOT]: { sessionId: BOT, userId: MAKER, teamId: TEAM, avatar: 'a' } as AgentConversation,
  [CHAT]: { sessionId: CHAT, userId: MAKER, teamId: TEAM } as AgentConversation,
  [FAR_BOT]: {
    sessionId: FAR_BOT,
    userId: MAKER,
    teamId: OTHER_TEAM,
    avatar: 'a',
  } as AgentConversation,
}
const members: Record<string, string[]> = { [TEAM]: [MAKER, TEAMMATE], [OTHER_TEAM]: [STRANGER] }
const tokens: Record<string, object> = {
  maker: { user: { id: MAKER }, sessionId: 'app' },
  teammate: { user: { id: TEAMMATE }, sessionId: 'app' },
  stranger: { user: { id: STRANGER }, sessionId: 'app' },
  'maker-cli': { user: { id: MAKER }, sessionId: 'app', cliToken: { id: 't', kind: 'personal' } },
  'maker-run': { user: { id: MAKER }, sessionId: 'app', agentRun: true },
}

useIdentity({
  authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never),
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(members[teamId]?.includes(userId) ? ({ userId, teamId } as never) : null),
})
useAgentDb({
  // As Nuphos reads them: in the asked team only, and a Bot is its maker's alone.
  getReadableConversation: (sessionId: string, viewer: string, teamId?: string) => {
    const found = conversations[sessionId]

    return Promise.resolve(
      found && found.teamId === teamId && (viewer === found.userId || !found.avatar) ? found : null,
    )
  },
})

const settings: MexericaVoiceSettings = {
  enabled: true,
  realtime: true,
  tts: true,
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
  botVoice: true,
}
const liveChoice = {
  mode: 'custom',
  speaks: true,
  readAloud: { provider: 'device', voice: 'Luciana' },
  live: { enabled: true, provider: 'openai', voice: 'cedar' },
}
let deps = memoryDeps({ implemented: READ_ALOUD_KEPT, ownedBot })

beforeEach(() => {
  deps = memoryDeps({ implemented: READ_ALOUD_KEPT, ownedBot })
})

const ask = async (
  path: string,
  { token = 'maker', team = TEAM, body, on = settings } = {} as {
    token?: string
    team?: string
    body?: unknown
    on?: MexericaVoiceSettings
  },
) => {
  const response = await createMexericaVoiceRoutes(on, deps)
    .onError(errorHandler)
    .request(`${path}${path.includes('?') ? '&' : '?'}teamId=${team}`, {
      method: body === undefined ? 'GET' : 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  return { status: response.status, body: (await response.json().catch(() => null)) as never }
}
const saveKey = (userId: string, provider: 'openai' | 'google', status: 'ok' | 'invalid' = 'ok') =>
  deps.store.put({
    userId,
    provider,
    secret: deps.sealer.seal('sk-fixture'),
    revision: 'r1',
    last4: '0000',
    status,
    checkedAt: new Date(),
    updatedAt: new Date(),
  })

describe('a Bot voice', () => {
  test('a Bot with nothing saved follows the account and speaks', async () => {
    expect(await ask(`/bots/${BOT}`)).toEqual({
      status: 200,
      body: { voice: { mode: 'default', speaks: true }, badge: 'read-aloud' } as never,
    })
  })

  test('its maker saves a choice on its own path and reads it back with the badge', async () => {
    await saveKey(MAKER, 'openai')
    const saved = await ask(`/bots/${BOT}`, { body: liveChoice })

    expect(saved).toEqual({ status: 200, body: { voice: liveChoice, badge: 'live' } as never })
    expect(deps.botVoices.get(BOT)).toEqual({ teamId: TEAM, userId: MAKER, choice: liveChoice })
    expect(await ask(`/bots/${BOT}`)).toEqual(saved)
  })

  test('an invalid choice is refused and the saved one is kept', async () => {
    await ask(`/bots/${BOT}`, { body: liveChoice })
    const refused = await ask(`/bots/${BOT}`, {
      body: { ...liveChoice, live: { enabled: true, provider: 'openai', voice: 'nobody' } },
    })

    expect(refused.status).toBe(422)
    expect(deps.botVoices.get(BOT)?.choice).toEqual(liveChoice)
  })

  test('a teammate who does not manage the Bot neither reads nor changes it', async () => {
    await ask(`/bots/${BOT}`, { body: liveChoice })

    expect((await ask(`/bots/${BOT}`, { token: 'teammate' })).status).toBe(404)
    expect(
      (await ask(`/bots/${BOT}`, { token: 'teammate', body: { mode: 'default', speaks: false } }))
        .status,
    ).toBe(404)
    expect(deps.botVoices.get(BOT)?.choice).toEqual(liveChoice)
  })

  test('someone from another team neither reads nor changes it, nor does its maker through another team', async () => {
    expect((await ask(`/bots/${BOT}`, { token: 'stranger', team: OTHER_TEAM })).status).toBe(404)
    expect(
      (
        await ask(`/bots/${BOT}`, {
          token: 'stranger',
          team: OTHER_TEAM,
          body: { mode: 'default', speaks: false },
        })
      ).status,
    ).toBe(404)
    expect((await ask(`/bots/${FAR_BOT}`)).status).toBe(404)
    expect(deps.botVoices.size).toBe(0)
  })

  test('a conversation that is not a Bot has no voice of its own', async () => {
    expect((await ask(`/bots/${CHAT}`, { body: liveChoice })).status).toBe(404)
  })

  test('only the person in the app: a CLI token or a task run is refused', async () => {
    expect((await ask(`/bots/${BOT}`, { token: 'maker-cli' })).status).toBe(403)
    expect((await ask(`/bots/${BOT}`, { token: 'maker-run', body: liveChoice })).status).toBe(403)
  })

  test('with its switch off it answers like a server that predates it', async () => {
    const off = { ...settings, botVoice: false }

    expect((await ask(`/bots/${BOT}`, { on: off })).status).toBe(404)
    expect((await ask(`/bots/${BOT}`, { on: off, body: liveChoice })).status).toBe(404)
    expect(deps.botVoices.size).toBe(0)
  })

  test("the badge is worked out with the key of whoever pays for the Bot, never the caller's", async () => {
    // The Bot's record names another account as its maker: the caller's key must not count.
    const shown = memoryDeps({
      implemented: READ_ALOUD_KEPT,
      ownedBot: () => Promise.resolve({ botId: BOT, teamId: TEAM, userId: TEAMMATE }),
    })

    deps = shown
    await saveKey(MAKER, 'openai')
    expect((await ask(`/bots/${BOT}`, { body: liveChoice })).body).toMatchObject({
      badge: 'read-aloud',
    })
    await saveKey(TEAMMATE, 'openai')
    expect((await ask(`/bots/${BOT}`)).body).toMatchObject({ badge: 'live' })
    expect(JSON.stringify((await ask(`/bots/${BOT}`)).body)).not.toContain('0000')
  })

  test('a broken key or no calls on the server leave the Bot only reading aloud', async () => {
    await saveKey(MAKER, 'openai', 'invalid')
    expect((await ask(`/bots/${BOT}`, { body: liveChoice })).body).toMatchObject({
      badge: 'read-aloud',
    })
    await saveKey(MAKER, 'openai')
    expect(
      (await ask(`/bots/${BOT}`, { on: { ...settings, realtime: false } })).body,
    ).toMatchObject({ badge: 'read-aloud' })
    expect(
      (await ask(`/bots/${BOT}`, { body: { mode: 'default', speaks: false } })).body,
    ).toMatchObject({ badge: 'none' })
  })
})

describe("a Bot reading with the maker's own voices", () => {
  const OWN = 'MakerOwnVoice00001'
  const elevenChoice = (voice: string) => ({
    mode: 'custom',
    speaks: true,
    readAloud: { provider: 'elevenlabs', model: 'eleven_v4_turbo', voice },
    live: { enabled: false },
  })

  beforeEach(async () => {
    deps = memoryDeps({
      implemented: READ_ALOUD_KEPT,
      ownedBot,
      upstream: () => Promise.resolve(Response.json({ voices: [{ voice_id: OWN, name: 'Own' }] })),
    })
    await deps.store.put({
      userId: MAKER,
      provider: 'elevenlabs',
      secret: deps.sealer.seal('fixture-eleven'),
      revision: 'r1',
      last4: '0000',
      status: 'ok',
      checkedAt: new Date(),
      updatedAt: new Date(),
    })
  })

  test("keeps a voice from the maker's account", async () => {
    expect(await ask(`/bots/${BOT}`, { body: elevenChoice(OWN) })).toMatchObject({
      status: 200,
      body: { voice: elevenChoice(OWN) },
    })
  })

  test('refuses a voice the account does not have, keeping nothing', async () => {
    const refused = await ask(`/bots/${BOT}`, { body: elevenChoice('SomeoneElse000001') })

    expect(refused).toMatchObject({
      status: 422,
      body: { error: { code: 'voice_choice_invalid' } },
    })
    expect(deps.botVoices.get(BOT)).toBeUndefined()
  })
})

describe('the Bot list', () => {
  test("answers only for the caller's own Bots", async () => {
    await ask(`/bots/${BOT}`, { body: { mode: 'default', speaks: false } })

    expect(await ask(`/bots?ids=${BOT},${CHAT},${FAR_BOT},nope`)).toEqual({
      status: 200,
      body: {
        bots: { [BOT]: { voice: { mode: 'default', speaks: false }, badge: 'none' } },
      } as never,
    })
    expect(await ask(`/bots?ids=${BOT}`, { token: 'teammate' })).toEqual({
      status: 200,
      body: { bots: {} } as never,
    })
  })

  test('a list too long is refused', async () => {
    const ids = Array.from({ length: BOT_VOICE_IDS_MAX + 1 }, (_, i) => `b${i}`).join(',')

    expect((await ask(`/bots?ids=${ids}`)).status).toBe(422)
  })
})
