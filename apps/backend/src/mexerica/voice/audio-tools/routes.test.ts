import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { ownedBot } from '../bot-voice-routes'
import { createMexericaVoiceRoutes } from '../routes'
import { memoryDeps } from '../test-doubles'

import { AUDIO_CHOICE_OFF } from './choice'

import type { AgentConversation } from '@/lib/agent/db'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

const id = () => new ObjectId().toHexString()
const MAKER = id()
const TEAMMATE = id()
const TEAM = id()
const BOT = 'bot-audio-fixture'
const OTHER_BOT = 'other-bot-audio-fixture'
const conversations: Record<string, AgentConversation> = {
  [BOT]: { sessionId: BOT, userId: MAKER, teamId: TEAM, avatar: 'a' } as AgentConversation,
  [OTHER_BOT]: {
    sessionId: OTHER_BOT,
    userId: TEAMMATE,
    teamId: TEAM,
    avatar: 'b',
  } as AgentConversation,
}
const tokens: Record<string, object> = {
  maker: { user: { id: MAKER }, sessionId: 'app' },
  teammate: { user: { id: TEAMMATE }, sessionId: 'app' },
}

useIdentity({
  authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never),
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(
      teamId === TEAM && [MAKER, TEAMMATE].includes(userId) ? ({ userId, teamId } as never) : null,
    ),
})
useAgentDb({
  getReadableConversation: (sessionId: string, viewer: string, teamId?: string) => {
    const found = conversations[sessionId]

    return Promise.resolve(
      found && found.teamId === teamId && viewer === found.userId ? found : null,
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
  audioTools: true,
  audioToolsDailyLimit: 20,
}
const on = { ...AUDIO_CHOICE_OFF, enabled: true, bots: { mode: 'all' as const, except: [] } }
let deps = memoryDeps({ ownedBot })

beforeEach(() => {
  deps = memoryDeps({ ownedBot })
})

const ask = async (
  path: string,
  { token = 'maker', body, with: offer = settings } = {} as {
    token?: string
    body?: unknown
    with?: MexericaVoiceSettings
  },
) => {
  const response = await createMexericaVoiceRoutes(offer, deps)
    .onError(errorHandler)
    .request(`${path}?teamId=${TEAM}`, {
      method: body === undefined ? 'GET' : 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  return { status: response.status, body: (await response.json().catch(() => null)) as never }
}

describe('the audio tools offer', () => {
  test('is announced with the services, tools and daily limit', async () => {
    const { voice } = (await ask('/capabilities')).body as { voice: { keys: string[] } }

    expect(voice).toMatchObject({
      audioTools: {
        services: ['elevenlabs'],
        tools: ['speech', 'sound_effects', 'clean_audio'],
        dailyLimit: 20,
      },
    })
    expect(voice.keys).toContain('elevenlabs')
  })

  test('is left out with the switch off or without Bot storage, and its routes answer 404', async () => {
    const off = { ...settings, audioTools: false }

    const offer = async (with_ = settings) =>
      ((await ask('/capabilities', { with: with_ })).body as { voice: object }).voice

    expect(await offer(off)).not.toHaveProperty('audioTools')
    expect(await offer()).toHaveProperty('audioTools')
    expect((await ask('/audio-tools/elevenlabs', { with: off })).status).toBe(404)
    deps = memoryDeps({ ownedBot, botStorage: () => false })
    expect(await ask('/capabilities')).not.toMatchObject({
      body: { audioTools: expect.anything() },
    })
    expect((await ask(`/audio-tools/bots/${BOT}`)).status).toBe(404)
  })
})

describe("a person's choice per service", () => {
  test('starts off and is saved for that person alone', async () => {
    expect(await ask('/audio-tools/elevenlabs')).toEqual({
      status: 200,
      body: { choice: AUDIO_CHOICE_OFF } as never,
    })
    expect(await ask('/audio-tools/elevenlabs', { body: on })).toEqual({
      status: 200,
      body: { choice: on } as never,
    })
    expect(deps.audioChoices.get(`${MAKER}:elevenlabs`)).toEqual(on)
    expect((await ask('/audio-tools/elevenlabs', { token: 'teammate' })).body).toEqual({
      choice: AUDIO_CHOICE_OFF,
    } as never)
  })

  test('an unknown service or a malformed body is refused', async () => {
    expect((await ask('/audio-tools/deepgram')).status).toBe(404)
    expect(
      (await ask('/audio-tools/elevenlabs', { body: { ...on, tools: ['clone_voice'] } })).status,
    ).toBe(422)
    expect(deps.audioChoices.size).toBe(0)
  })

  test("only the person's own Bots can be named", async () => {
    const some = { ...on, bots: { mode: 'some', ids: [BOT] } }

    expect((await ask('/audio-tools/elevenlabs', { body: some })).status).toBe(200)
    const stranger = { ...on, bots: { mode: 'some', ids: [BOT, OTHER_BOT] } }

    expect((await ask('/audio-tools/elevenlabs', { body: stranger })).status).toBe(404)
    expect(deps.audioChoices.get(`${MAKER}:elevenlabs`)?.bots).toEqual(some.bots as never)
  })
})

describe('the switch on a Bot', () => {
  test('its maker reads and flips it per service', async () => {
    await ask('/audio-tools/elevenlabs', { body: { ...on, bots: { mode: 'some', ids: [] } } })
    expect(await ask(`/audio-tools/bots/${BOT}`)).toEqual({
      status: 200,
      body: { services: { elevenlabs: { enabled: true, allowed: false } } } as never,
    })
    expect(
      await ask(`/audio-tools/bots/${BOT}`, { body: { services: { elevenlabs: true } } }),
    ).toEqual({
      status: 200,
      body: { services: { elevenlabs: { enabled: true, allowed: true } } } as never,
    })
    expect(deps.audioChoices.get(`${MAKER}:elevenlabs`)?.bots).toEqual({
      mode: 'some',
      ids: [BOT],
    })
  })

  test('cannot be turned on while the service is off', async () => {
    const refused = await ask(`/audio-tools/bots/${BOT}`, {
      body: { services: { elevenlabs: true } },
    })

    expect(refused).toMatchObject({
      status: 409,
      body: { error: { code: 'voice_audio_tools_off' } },
    })
  })

  test('someone else, even in the team, finds no such Bot', async () => {
    await ask('/audio-tools/elevenlabs', { body: on })
    expect((await ask(`/audio-tools/bots/${BOT}`, { token: 'teammate' })).status).toBe(404)
    expect(
      (
        await ask(`/audio-tools/bots/${BOT}`, {
          token: 'teammate',
          body: { services: { elevenlabs: false } },
        })
      ).status,
    ).toBe(404)
    expect(deps.audioChoices.get(`${MAKER}:elevenlabs`)).toEqual(on)
  })
})
