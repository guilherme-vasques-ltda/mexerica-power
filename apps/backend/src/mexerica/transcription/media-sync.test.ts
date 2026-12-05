import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { addTranscriptionBotRoutes } from './bot-routes'
import { bridgeMediaTypes, mediaOnOpen, transcriptionIntake } from './media-sync'

import type { BotTranscriptionSettings } from './settings'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { AuthVariables } from '@/middleware/auth'
import type { BridgeEvents } from '@/mexerica/whatsapp/bridge-client'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'
import type { SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

const SETTINGS: MexericaTranscriptionSettings = {
  enabled: true,
  managedKey: undefined,
  freeMinutes: 0,
  overageUsdPerHour: null,
  maxFileMinutes: 60,
  maxFileBytes: 1_000_000,
  alertMinutes: null,
  apiUrl: 'https://api.example.test',
  uploadHosts: ['uploads.example.test'],
}

const number = (over: Partial<WhatsappNumber> = {}): WhatsappNumber => ({
  botId: 'bot_1',
  teamId: 'team_1',
  ownerId: 'owner_1',
  state: 'connected',
  maskedNumber: null,
  pairedAt: null,
  pairingUntil: null,
  settings: {},
  risk: null,
  generation: 3,
  updatedAt: new Date(),
  ...over,
})

function bridge(features = ['media.upload']) {
  const calls: { method: string; params: unknown }[] = []

  return {
    calls,
    features: new Set(features),
    request: (method: string, params?: unknown) => {
      calls.push({ method, params })

      return Promise.resolve({ types: [] })
    },
  }
}

const choice =
  (over: Partial<BotTranscriptionSettings> = {}) =>
  () =>
    Promise.resolve<BotTranscriptionSettings>({
      audio: false,
      video: false,
      contacts: 'marked',
      ...over,
    })

const choiceAt =
  (rev: number, over: Partial<BotTranscriptionSettings> = {}) =>
  () =>
    Promise.resolve({
      settings: { audio: false, video: false, contacts: 'marked' as const, ...over },
      rev,
      synced: 0,
    })

const sync = (over: { settings?: Partial<MexericaTranscriptionSettings>; key?: boolean } = {}) => ({
  settings: () => ({ ...SETTINGS, ...over.settings }),
  hasKey: () => Promise.resolve(over.key ?? true),
})

const received = (
  over: Partial<BridgeEvents['message.received']> = {},
): BridgeEvents['message.received'] => ({
  account: 'bot_1',
  generation: 3,
  id: 'WA1',
  chat: '5511987654321@s.whatsapp.net',
  sender: '5511987654321@s.whatsapp.net',
  fromMe: false,
  group: false,
  kind: 'other',
  media: { type: 'audio', seconds: 12, bytes: 20_000, mimetype: 'audio/ogg' },
  timestamp: 1,
  ...over,
})

describe('which media the bridge may keep', () => {
  test('only the kinds turned on, and none without hosts, a key or the feature on', async () => {
    const audio = choice({ audio: true })

    expect(await bridgeMediaTypes({ ...sync(), botSettings: audio }, number())).toEqual(['audio'])
    expect(
      await bridgeMediaTypes({ ...sync(), botSettings: choice({ video: true }) }, number()),
    ).toEqual(['video'])
    for (const deps of [
      sync({ settings: { enabled: false } }),
      sync({ settings: { uploadHosts: [] } }),
      sync({ key: false }),
    ]) {
      expect(await bridgeMediaTypes({ ...deps, botSettings: audio }, number())).toEqual([])
    }
  })

  test('an opened socket learns its kinds again with its attempt; others are not asked', async () => {
    const current = bridge()
    const synced: number[] = []
    const onOpen = mediaOnOpen({
      ...sync(),
      choice: choiceAt(7, { audio: true }),
      numbers: { get: () => Promise.resolve(number()) },
      markSynced: (_botId, rev) => {
        synced.push(rev)

        return Promise.resolve()
      },
    })
    const state = (over: Partial<BridgeEvents['account.state']>) => ({
      account: 'bot_1',
      generation: 3,
      state: 'open' as const,
      ...over,
    })

    await onOpen(current, state({}))
    expect(current.calls).toEqual([
      { method: 'account.media', params: { account: 'bot_1', generation: 3, types: ['audio'] } },
    ])
    expect(synced).toEqual([7])
    for (const event of [
      state({ generation: 2 }),
      state({ state: 'closed' }),
      state({ generation: undefined }),
    ]) {
      const other = bridge()

      await onOpen(other, event)
      expect(other.calls).toEqual([])
    }
    const nothingOn = bridge()

    await mediaOnOpen({
      ...sync(),
      choice: choiceAt(1),
      numbers: { get: () => Promise.resolve(number()) },
      markSynced: () => Promise.resolve(),
    })(nothingOn, state({}))
    expect(nothingOn.calls).toEqual([])
  })
})

describe('queueing received media', () => {
  const keys = {} as SessionSealKeys

  test('only a kind turned on, from someone else, with plausible sizes, is queued', async () => {
    const queued: unknown[] = []
    const intake = (botSettings = choice({ audio: true }), settings = sync()) =>
      transcriptionIntake({
        ...settings,
        botSettings,
        keys: () => keys,
        enqueue: (_keys, job) => {
          queued.push(job)

          return Promise.resolve(true)
        },
      })

    await intake()(number(), received())
    expect(queued).toEqual([
      {
        botId: 'bot_1',
        teamId: 'team_1',
        ownerId: 'owner_1',
        generation: 3,
        type: 'audio',
        seconds: 12,
        bytes: 20_000,
        chat: '5511987654321@s.whatsapp.net',
        waId: 'WA1',
      },
    ])
    queued.length = 0
    await intake()(number(), received({ fromMe: true }))
    await intake()(number(), received({ media: undefined }))
    await intake()(
      number(),
      received({ media: { type: 'video', seconds: 1, bytes: 1, mimetype: 'video/mp4' } }),
    )
    await intake()(
      number(),
      received({ media: { type: 'audio', seconds: -1, bytes: 1, mimetype: 'audio/ogg' } }),
    )
    await intake()(
      number(),
      received({ media: { type: 'image', seconds: 0, bytes: 1, mimetype: 'image/png' } }),
    )
    await intake(choice())(number(), received())
    await intake(choice({ audio: true }), sync({ settings: { enabled: false } }))(
      number(),
      received(),
    )
    await intake(choice({ audio: true }), sync({ settings: { uploadHosts: [] } }))(
      number(),
      received(),
    )
    expect(queued).toEqual([])
  })
})

describe('the owner choice route', () => {
  function app(
    over: {
      settings?: Partial<MexericaTranscriptionSettings>
      state?: WhatsappNumber['state']
      bridgeFails?: boolean
      features?: string[]
    } = {},
  ) {
    const current = bridge(over.features)
    const dropped: unknown[] = []
    const synced: number[] = []
    let saved: BotTranscriptionSettings = { audio: true, video: true, contacts: 'marked' }
    let rev = 0
    const routes = new Hono<{ Variables: AuthVariables }>()

    routes.onError(errorHandler)
    addTranscriptionBotRoutes(routes, {
      ...sync({ settings: over.settings }),
      owned: () => Promise.resolve({ teamId: 'team_1', botId: 'bot_1', userId: 'owner_1' }),
      numbers: {
        get: () => Promise.resolve(number({ state: over.state ?? 'connected' })),
        ensure: () => Promise.resolve(number()),
      },
      bridge: () =>
        over.bridgeFails
          ? { ...current, request: () => Promise.reject(new Error('no answer')) }
          : current,
      read: () => Promise.resolve(saved),
      choice: () => Promise.resolve({ settings: saved, rev, synced: 0 }),
      save: (_botId, patch) => {
        saved = { ...saved, ...patch }
        rev++

        return Promise.resolve({ settings: saved, rev, synced: 0 })
      },
      markSynced: (_botId, at) => {
        synced.push(at)

        return Promise.resolve()
      },
      drop: (_botId, types) => {
        dropped.push(types)

        return Promise.resolve()
      },
    })

    return { routes, current, dropped, synced }
  }
  const put = (routes: Hono<{ Variables: AuthVariables }>, body: unknown) =>
    routes.request('/team_1/bots/bot_1/transcription', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

  test('turning a kind off drops its queue and tells the bridge at once', async () => {
    const { routes, current, dropped, synced } = app()
    const response = await put(routes, { video: false })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      transcription: { audio: true, video: false, contacts: 'marked' },
      ready: true,
    })
    expect(dropped).toEqual([['video']])
    expect(current.calls).toEqual([
      { method: 'account.media', params: { account: 'bot_1', generation: 3, types: ['audio'] } },
    ])
    expect(synced).toEqual([1])
  })

  test('a change the bridge did not confirm is answered as pending, never as done', async () => {
    const { routes, dropped, synced } = app({ bridgeFails: true })
    const response = await put(routes, { audio: false, video: false })

    expect(response.status).toBe(202)
    expect(await response.json()).toMatchObject({ pending: true })
    expect(dropped).toEqual([['audio', 'video']])
    expect(synced).toEqual([])
  })

  test('two changes at once reach the bridge in order, each with the newest choice', async () => {
    const { routes, current } = app()

    await Promise.all([put(routes, { video: false }), put(routes, { audio: false })])
    expect(current.calls.at(-1)?.params).toEqual({ account: 'bot_1', generation: 3, types: [] })
  })

  test('a number that is not linked is not asked; unknown fields are refused', async () => {
    const { routes, current } = app({ state: 'off' })

    expect((await put(routes, { audio: false })).status).toBe(200)
    expect(current.calls).toEqual([])
    expect((await put(routes, { audio: true, payer: 'x' })).status).toBe(400)
  })

  test('ready needs a bridge that can send media', async () => {
    const { routes } = app({ features: [] })
    const response = await routes.request('/team_1/bots/bot_1/transcription')

    expect(await response.json()).toMatchObject({ ready: false })
  })

  test('with transcription off the route answers as an older server', async () => {
    const { routes } = app({ settings: { enabled: false } })

    expect((await routes.request('/team_1/bots/bot_1/transcription')).status).toBe(404)
    expect((await put(routes, { audio: true })).status).toBe(404)
  })
})
