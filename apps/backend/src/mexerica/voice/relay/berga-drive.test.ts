import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError, errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import { ownedBot } from '../bot-voice-routes'
import { createMexericaVoiceRoutes } from '../routes'
import { memoryBergaDrive, memoryDeps } from '../test-doubles'

import { BERGA_DRIVE_BOTS_MAX } from './berga-drive'

import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AgentConversation } from '@/lib/agent/db'

useReservedBoundary(noReservedBots)

const id = () => new ObjectId().toHexString()
const OWNER = id()
const TEAMMATE = id()
const TEAM = id()
const OTHER_TEAM = id()
const BOT = 'drive-bot-fixture'
const CHAT = 'drive-chat-fixture'
const THEIRS = 'drive-teammate-bot-fixture'
const FAR_BOT = 'drive-far-bot-fixture'
const conversations: Record<string, AgentConversation> = {
  [BOT]: { sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' } as AgentConversation,
  [CHAT]: { sessionId: CHAT, userId: OWNER, teamId: TEAM } as AgentConversation,
  [THEIRS]: { sessionId: THEIRS, userId: TEAMMATE, teamId: TEAM, avatar: 'a' } as AgentConversation,
  [FAR_BOT]: {
    sessionId: FAR_BOT,
    userId: OWNER,
    teamId: OTHER_TEAM,
    avatar: 'a',
  } as AgentConversation,
}
const members: Record<string, string[]> = { [TEAM]: [OWNER, TEAMMATE], [OTHER_TEAM]: [OWNER] }
const tokens: Record<string, object> = {
  owner: { user: { id: OWNER }, sessionId: 'app' },
  teammate: { user: { id: TEAMMATE }, sessionId: 'app' },
  'owner-cli': { user: { id: OWNER }, sessionId: 'app', cliToken: { id: 't', kind: 'personal' } },
  'owner-run': { user: { id: OWNER }, sessionId: 'app', agentRun: true },
}

useIdentity({
  authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never),
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(members[teamId]?.includes(userId) ? ({ userId, teamId } as never) : null),
})
useAgentDb({
  getReadableConversation: (sessionId: string, viewer: string, teamId?: string) => {
    const found = conversations[sessionId]

    return Promise.resolve(
      found && found.teamId === teamId && (viewer === found.userId || !found.avatar) ? found : null,
    )
  },
})

const on: MexericaVoiceSettings = {
  enabled: true,
  realtime: true,
  tts: false,
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
  berga: true,
  bergaActs: true,
  bergaActsFor: [`${TEAM}:${OWNER}`, `${TEAM}:${TEAMMATE}`],
}
const START = new Date('2026-12-18T12:00:00Z')
let now = START
const drive = memoryBergaDrive()
const { kept } = drive
/** Whether the sign-in was verified a moment ago, as the server's own check would answer. */
let recent = true
const recentSignIn = () =>
  recent
    ? Promise.resolve()
    : Promise.reject(new AppError(403, 'reauth_required', 'Sign in again to continue.'))
const good = { version: 1, bots: [BOT], actions: ['event'], minutes: 30, heard: true }

beforeEach(() => {
  now = START
  kept.clear()
  recent = true
})

const ask = async (
  method: 'GET' | 'PUT' | 'DELETE',
  { token = 'owner', team = TEAM, body, settings = on } = {} as {
    token?: string
    team?: string
    body?: unknown
    settings?: MexericaVoiceSettings
  },
) => {
  const response = await createMexericaVoiceRoutes(settings, {
    ...memoryDeps({ ownedBot, now: () => now }),
    drive,
    recentSignIn,
  })
    .onError(errorHandler)
    .request(`/relay/berga-drive?teamId=${team}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  return {
    status: response.status,
    body: (await response.json().catch(() => null)) as {
      active?: {
        teamId: string
        bots: string[]
        actions: string[]
        expiresAt: string
        used: boolean
      }
      error?: { code?: string }
    } & Record<string, unknown>,
  }
}

describe('what the Berga may do by voice in one call', () => {
  test('with either switch off the routes are not there, and nothing is kept', async () => {
    for (const settings of [
      { ...on, bergaActs: false },
      // On, for nobody or for somebody else: this person has no such routes.
      { ...on, bergaActsFor: [] },
      { ...on, bergaActsFor: [`${TEAM}:${TEAMMATE}`, `${OTHER_TEAM}:${OWNER}`] },
      { ...on, berga: false },
      { ...on, realtime: false },
      { ...on, enabled: false },
    ]) {
      for (const method of ['GET', 'PUT', 'DELETE'] as const)
        expect(
          (await ask(method, { settings, body: method === 'PUT' ? good : undefined })).status,
        ).toBe(404)
    }
    expect(kept.size).toBe(0)
  })

  test('the app is told it can be given only by who it is on for, in that team', async () => {
    const offered = async (token: string, team: string | undefined, settings = on) => {
      const response = await createMexericaVoiceRoutes(settings, {
        ...memoryDeps({ ownedBot, now: () => now }),
        drive,
        recentSignIn,
      })
        .onError(errorHandler)
        .request(team ? `/capabilities?teamId=${team}` : '/capabilities', {
          headers: { Authorization: `Bearer ${token}` },
        })
      const body = (await response.json()) as { voice?: { relay?: Record<string, unknown> } }

      return body.voice?.relay
    }
    const onlyOwner = { ...on, bergaActsFor: [`${TEAM}:${OWNER}`] }

    expect(await offered('owner', TEAM, onlyOwner)).toMatchObject({ berga: 1, bergaActs: 1 })
    for (const [token, team] of [
      ['teammate', TEAM],
      ['owner', OTHER_TEAM],
      ['owner', undefined],
    ] as const) {
      const relay = await offered(token, team, onlyOwner)

      // Everything else of the call is offered as before.
      expect(relay).toMatchObject({ berga: 1 })
      expect(relay).not.toHaveProperty('bergaActs')
    }
    expect(await offered('owner', TEAM, { ...on, bergaActsFor: [] })).not.toHaveProperty(
      'bergaActs',
    )
    // And the teammate it is not on for has no routes, while the owner has.
    expect((await ask('GET', { token: 'teammate', settings: onlyOwner })).status).toBe(404)
    expect((await ask('PUT', { token: 'teammate', settings: onlyOwner, body: good })).status).toBe(
      404,
    )
    expect((await ask('GET', { settings: onlyOwner })).status).toBe(200)
    // With no list, as it ships, it is offered to everyone and the routes are there for everyone.
    const { bergaActsFor: _list, ...everyone } = on

    for (const token of ['owner', 'teammate']) {
      expect(await offered(token, TEAM, everyone)).toMatchObject({ bergaActs: 1 })
      expect((await ask('GET', { token, settings: everyone })).status).toBe(200)
    }
    expect(kept.size).toBe(0)
  })

  test('only the person signed in to an app reads or gives it', async () => {
    for (const token of ['owner-cli', 'owner-run']) {
      expect((await ask('GET', { token })).status).toBe(403)
      expect((await ask('PUT', { token, body: good })).status).toBe(403)
    }
    expect((await ask('PUT', { token: 'nobody', body: good })).status).toBe(401)
    expect(kept.size).toBe(0)
  })

  test('nothing is in force until it is given; given, it names the team, the Bots, the actions and when it lapses', async () => {
    expect((await ask('GET')).body).toEqual({
      version: 1,
      actions: ['event'],
      minutes: [15, 30, 60],
    })
    const given = await ask('PUT', { body: good })

    expect(given.status).toBe(200)
    expect(given.body.active).toEqual({
      teamId: TEAM,
      bots: [BOT],
      actions: ['event'],
      expiresAt: '2026-12-18T12:30:00.000Z',
      used: false,
    })
    expect((await ask('GET')).body.active).toEqual(given.body.active)
    // It is the person's own: a teammate reads nothing of it.
    expect((await ask('GET', { token: 'teammate' })).body.active).toBeUndefined()
  })

  test('it lapses by itself, and reading it does not renew it', async () => {
    await ask('PUT', { body: { ...good, minutes: 15 } })
    now = new Date(START.getTime() + 14 * 60_000)
    expect((await ask('GET')).body.active?.expiresAt).toBe('2026-12-18T12:15:00.000Z')
    now = new Date(START.getTime() + 15 * 60_000)
    expect((await ask('GET')).body.active).toBeUndefined()
    expect(await drive.take(OWNER, { id: 'call-1', teamId: TEAM }, now)).toBeNull()
  })

  test('it serves one call: the first that takes it, in its team, and ends with that call', async () => {
    await ask('PUT', { body: good })
    expect(await drive.take(OWNER, { id: 'call-far', teamId: OTHER_TEAM }, now)).toBeNull()
    expect(await drive.take(OWNER, { id: 'call-1', teamId: TEAM }, now)).toMatchObject({
      bots: [BOT],
      callId: 'call-1',
    })
    expect((await ask('GET')).body.active?.used).toBe(true)
    // The same call reads it again; another call never does.
    expect(await drive.take(OWNER, { id: 'call-1', teamId: TEAM }, now)).not.toBeNull()
    expect(await drive.take(OWNER, { id: 'call-2', teamId: TEAM }, now)).toBeNull()
    // Another call ending takes nothing back; its own call ending does.
    await drive.end(OWNER, 'call-2')
    expect((await ask('GET')).body.active).toBeDefined()
    await drive.end(OWNER, 'call-1')
    expect((await ask('GET')).body.active).toBeUndefined()
  })

  test('being signed in is not enough: the sign-in has to be verified a moment ago', async () => {
    recent = false
    const refused = await ask('PUT', { body: good })

    expect(refused.status).toBe(403)
    expect(refused.body.error?.code).toBe('reauth_required')
    expect(kept.size).toBe(0)
    // Reading and taking back need no more than the sign-in; a choice not whole is refused as before.
    expect((await ask('GET')).status).toBe(200)
    expect((await ask('DELETE')).status).toBe(200)
    expect((await ask('PUT', { body: { ...good, minutes: 45 } })).status).toBe(400)
    recent = true
    expect((await ask('PUT', { body: good })).status).toBe(200)
    // What was given stays when a later try is refused.
    recent = false
    expect((await ask('PUT', { body: { ...good, minutes: 60 } })).status).toBe(403)
    expect((await ask('GET')).body.active?.expiresAt).toBe('2026-12-18T12:30:00.000Z')
  })

  test('the person takes it back at any time', async () => {
    await ask('PUT', { body: good })
    expect((await ask('DELETE')).body.active).toBeUndefined()
    expect(kept.size).toBe(0)
  })

  test('what is not said whole is refused, and nothing is kept', async () => {
    const many = Array.from({ length: BERGA_DRIVE_BOTS_MAX + 1 }, (_, n) => `bot-${String(n)}`)

    for (const body of [
      null,
      { ...good, heard: false },
      { ...good, heard: 'yes' },
      { ...good, minutes: 45 },
      { ...good, minutes: 600 },
      { ...good, actions: [] },
      { ...good, actions: ['message'] },
      { ...good, actions: ['event', 'delete'] },
      { ...good, actions: 'event' },
      // A private task has no voice path yet: it is neither offered nor taken.
      { ...good, actions: ['task'] },
      { ...good, actions: ['task', 'event'] },
      { ...good, bots: BOT },
      { ...good, bots: [''] },
      { ...good, bots: many },
    ])
      expect((await ask('PUT', { body })).status, JSON.stringify(body)).toBe(body ? 400 : 409)
    expect((await ask('PUT', { body: { ...good, version: 2 } })).body.error?.code).toBe(
      'voice_berga_drive_changed',
    )
    expect(kept.size).toBe(0)
  })

  test('only the person’s own Bots in the team it is given in can be named', async () => {
    for (const bots of [[CHAT], [THEIRS], [FAR_BOT], [BOT, 'no-such-bot']])
      expect((await ask('PUT', { body: { ...good, bots } })).status, bots.join()).toBe(404)
    // A team the person is not in, or no team at all.
    expect((await ask('PUT', { token: 'teammate', team: OTHER_TEAM, body: good })).status).not.toBe(
      200,
    )
    expect(kept.size).toBe(0)
    // No Bot at all is a permission for the Berga's own actions only.
    expect((await ask('PUT', { body: { ...good, bots: [] } })).body.active?.bots).toEqual([])
  })
})
