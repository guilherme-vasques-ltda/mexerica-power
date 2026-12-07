import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { addTranscriptionBotRoutes } from './bot-routes'
import {
  bridgeMediaTypes,
  mediaOnOpen,
  mediaSyncDue,
  resyncBridgeMedia,
  someonePays,
  syncBotMedia,
  transcriptionIntake,
} from './media-sync'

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

function bridge(features = ['media.revision', 'media.staged']) {
  const calls: { method: string; params: unknown }[] = []

  return {
    calls,
    features: new Set(features),
    request: (method: string, params?: unknown) => {
      calls.push({ method, params })

      return Promise.resolve({ types: [], rev: (params as { rev?: number }).rev })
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
      off: {},
    })

const sync = (over: { settings?: Partial<MexericaTranscriptionSettings>; key?: boolean } = {}) => ({
  settings: () => ({ ...SETTINGS, ...over.settings }),
  canPay: () => Promise.resolve(over.key ?? true),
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

  test('while the bot storage keeps media, the bridge keeps every kind; off, only those chosen', async () => {
    const none = choice()

    for (const deps of [sync(), sync({ settings: { enabled: false } }), sync({ key: false })]) {
      expect(
        await bridgeMediaTypes({ ...deps, botSettings: none, storesMedia: () => true }, number()),
      ).toEqual(['audio', 'video', 'image', 'document'])
      expect(
        await bridgeMediaTypes({ ...deps, botSettings: none, storesMedia: () => false }, number()),
      ).toEqual([])
    }
  })

  test('the storage turning on or off raises the revisions first; an older server marks none', async () => {
    const marked: [boolean, string | undefined][] = []
    const markStorage = (on: boolean, botId?: string) => {
      marked.push([on, botId])

      return Promise.resolve()
    }
    const empty = {
      unsynced: () => Promise.resolve([]),
      numbers: { get: () => Promise.resolve(null) },
    }

    await resyncBridgeMedia({ ...sync(), ...empty, storesMedia: () => true, markStorage }, bridge())
    await resyncBridgeMedia(
      { ...sync(), ...empty, storesMedia: () => false, markStorage },
      bridge(),
    )
    await resyncBridgeMedia({ ...sync(), ...empty, markStorage }, bridge())
    await mediaOnOpen({
      ...sync(),
      ...empty,
      unconfirm: () => Promise.resolve(),
      delay: () => Promise.resolve(),
      storesMedia: () => true,
      markStorage,
    })(bridge(), { account: 'bot_1', generation: 3, state: 'open' } as never)
    expect(marked).toEqual([
      [true, undefined],
      [false, undefined],
      [true, 'bot_1'],
    ])
  })

  test('the storage turned off with transcription off still sends the bridge an empty list', async () => {
    let stores = true
    let left = false
    const marked: boolean[] = []
    const deps = {
      ...sync({ settings: { enabled: false } }),
      storesMedia: () => stores,
      storedLeft: () => Promise.resolve(left),
      markStorage: (on: boolean) => {
        marked.push(on)
        left = on

        return Promise.resolve()
      },
      unsynced: () => Promise.resolve(['bot_1']),
      numbers: { get: () => Promise.resolve(number()) },
      choice: choiceAt(2),
      markSynced: () => Promise.resolve(),
    }
    const sent = bridge()
    const tick = async () => {
      if (await mediaSyncDue(deps)) await resyncBridgeMedia(deps, sent)
    }

    await tick()
    stores = false
    await tick()
    await tick()
    expect(marked).toEqual([true, false])
    expect(sent.calls.map((call) => (call.params as { types: string[] }).types)).toEqual([
      ['audio', 'video'],
      [],
    ])
  })

  test('an owner without a key of their own is paid for where the operator offers it', async () => {
    const audio = choice({ audio: true })
    const asked: string[] = []
    const ownKey = (userId: string) => {
      asked.push(userId)

      return Promise.resolve(false)
    }
    const keep = (managedKey?: string) => {
      const settings = () => ({ ...SETTINGS, managedKey })

      return bridgeMediaTypes(
        { settings, canPay: someonePays(settings, ownKey), botSettings: audio },
        number(),
      )
    }

    expect(await keep('operator-key')).toEqual(['audio'])
    expect(await keep()).toEqual([])
    expect(asked).toEqual([number().ownerId])
  })

  const state = (over: Partial<BridgeEvents['account.state']> = {}) => ({
    account: 'bot_1',
    generation: 3,
    state: 'open' as const,
    ...over,
  })
  const quiet = { unconfirm: () => Promise.resolve(), delay: () => Promise.resolve() }

  test('an opened socket learns its kinds again with its attempt; others are not asked', async () => {
    const current = bridge()
    const synced: number[] = []
    const onOpen = mediaOnOpen({
      ...sync(),
      ...quiet,
      choice: choiceAt(7, { audio: true }),
      numbers: { get: () => Promise.resolve(number()) },
      markSynced: (_botId, rev) => {
        synced.push(rev)

        return Promise.resolve()
      },
    })

    await onOpen(current, state())
    expect(current.calls).toEqual([
      {
        method: 'account.media',
        params: { account: 'bot_1', generation: 3, types: ['audio'], rev: 7 },
      },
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
    const neverChosen = bridge()

    await mediaOnOpen({
      ...sync(),
      ...quiet,
      choice: choiceAt(0),
      numbers: { get: () => Promise.resolve(number()) },
      markSynced: () => Promise.resolve(),
    })(neverChosen, state())
    expect(neverChosen.calls).toEqual([])
  })

  test('an open seen before the number is saved as linked waits for it, and is swept if not', async () => {
    const reads = ['pairing', 'pairing', 'connected'] as const
    const forgotten: string[] = []
    const current = bridge()
    let read = 0

    await mediaOnOpen({
      ...sync(),
      delay: () => Promise.resolve(),
      unconfirm: (botId) => {
        forgotten.push(botId)

        return Promise.resolve()
      },
      choice: choiceAt(4, { audio: true }),
      numbers: { get: () => Promise.resolve(number({ state: reads[read++] ?? 'connected' })) },
      markSynced: () => Promise.resolve(),
    })(current, state())
    expect(forgotten).toEqual(['bot_1'])
    expect(current.calls).toHaveLength(1)
    const never = bridge()

    await mediaOnOpen({
      ...sync(),
      ...quiet,
      choice: choiceAt(4, { audio: true }),
      numbers: { get: () => Promise.resolve(number({ state: 'pairing' })) },
      markSynced: () => Promise.resolve(),
    })(never, state())
    expect(never.calls).toEqual([])
  })

  test('two servers answering in reverse order leave the newest choice on the bridge', async () => {
    const held = { types: [] as string[], rev: -1 }
    const shared = {
      features: new Set(['media.revision', 'media.staged']),
      request: (_method: string, params?: unknown) => {
        const { types, rev } = params as { types: string[]; rev: number }

        if (rev >= held.rev) Object.assign(held, { types, rev })

        return Promise.resolve({ types: held.types, rev: held.rev })
      },
    }
    const synced: number[] = []
    const server = (rev: number, audio: boolean) => ({
      ...sync(),
      choice: choiceAt(rev, { audio }),
      numbers: { get: () => Promise.resolve(number()) },
      markSynced: (_botId: string, at: number) => {
        synced.push(at)

        return Promise.resolve()
      },
    })

    expect(await syncBotMedia(server(2, false), shared, 'bot_1')).toEqual([])
    expect(await syncBotMedia(server(1, true), shared, 'bot_1')).toEqual(['audio'])
    expect(held).toEqual({ types: [], rev: 2 })
    expect(synced).toEqual([2, 2])
    // A sync that read the key before it was removed lands after the revocation: refused.
    const keyed = (rev: number, key: boolean) => ({
      ...server(rev, true),
      canPay: () => Promise.resolve(key),
    })

    expect(await syncBotMedia(keyed(4, false), shared, 'bot_1')).toEqual([])
    await syncBotMedia(keyed(3, true), shared, 'bot_1')
    expect(held).toEqual({ types: [], rev: 4 })
    const outdated = { ...shared, request: () => Promise.resolve({ types: [] }) }

    await expect(syncBotMedia(server(3, true), outdated, 'bot_1')).rejects.toMatchObject({
      code: 'transcription_bridge_outdated',
    })
  })
})

describe('queueing received media', () => {
  const keys = {} as SessionSealKeys

  test('numbers that keep failing never hide the ones after them from the sweep', async () => {
    const ids = Array.from({ length: 203 }, (_, i) => `bot_${String(i).padStart(3, '0')}`)
    const asked: (string | undefined)[] = []
    const tried: string[] = []

    await resyncBridgeMedia(
      {
        ...sync(),
        numbers: {
          get: (botId) => {
            tried.push(botId)

            return Promise.reject(new Error('down'))
          },
        },
        unsynced: (after) => {
          asked.push(after)
          const from = after === undefined ? 0 : ids.indexOf(after) + 1

          return Promise.resolve(ids.slice(from, from + 200))
        },
      },
      bridge(),
    )
    expect(asked).toEqual([undefined, 'bot_199'])
    expect(tried).toEqual(ids)
  })

  test('only a kind turned on, from someone else, with plausible sizes, is queued', async () => {
    const queued: unknown[] = []
    const intake = (botSettings = choice({ audio: true }), settings = sync()) =>
      transcriptionIntake({
        ...settings,
        choice: () =>
          botSettings().then((saved) => ({ settings: saved, rev: 5, synced: 0, off: {} })),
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
        choiceRev: 5,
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
    for (const media of [
      { type: 'image', seconds: 0, bytes: 1, mimetype: 'image/jpeg' },
      { type: 'document', seconds: 0, bytes: 1, mimetype: 'audio/mpeg', name: 'a.mp3' },
    ]) {
      await intake(choice({ audio: true, video: true }))(number(), received({ media }))
    }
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
      choice: () => Promise.resolve({ settings: saved, rev, synced: 0, off: {} }),
      save: (_botId, patch) => {
        saved = { ...saved, ...patch }
        rev++

        return Promise.resolve({ settings: saved, rev, synced: 0, off: {} })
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
      {
        method: 'account.media',
        params: { account: 'bot_1', generation: 3, types: ['audio'], rev: 1 },
      },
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
    expect(current.calls.at(-1)?.params).toEqual({
      account: 'bot_1',
      generation: 3,
      types: [],
      rev: 2,
    })
  })

  test('a number that is not linked is not asked; unknown fields are refused', async () => {
    const { routes, current } = app({ state: 'off' })

    expect((await put(routes, { audio: false })).status).toBe(200)
    expect(current.calls).toEqual([])
    expect((await put(routes, { audio: true, payer: 'x' })).status).toBe(400)
  })

  test('ready needs a bridge that can send media and orders choices by revision', async () => {
    for (const features of [[], ['media.upload'], ['media.upload', 'media.revision']]) {
      const { routes, current } = app({ features })
      const response = await routes.request('/team_1/bots/bot_1/transcription')

      expect(await response.json()).toMatchObject({ ready: false })
      expect((await put(routes, { audio: true })).status).toBe(200)
      expect(current.calls).toEqual([])
    }
  })

  test('with transcription off the route answers as an older server', async () => {
    const { routes } = app({ settings: { enabled: false } })

    expect((await routes.request('/team_1/bots/bot_1/transcription')).status).toBe(404)
    expect((await put(routes, { audio: true })).status).toBe(404)
  })
})
