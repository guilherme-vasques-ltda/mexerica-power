// A Bot's own script on its maker's fal.ai key, end to end, with a stand-in for fal.ai.
import { beforeEach, describe, expect, test } from 'bun:test'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { isMeetingSafeTool } from '@/lib/meetings/restricted-profile'
import { OUTSIDE_TOOLS } from '@/mexerica/berga/autopilot-turn-tools'
import { requireAuth } from '@/middleware/auth'

import { falDigest, PASS_TTL_MS } from './relay'
import { FAL_CARD } from '@/mexerica/turn-cards/kept'

import { FAL_TOOL, falToolModuleWith } from './relay-module'
import { createFalRelayRoutes } from './relay-routes'
import {
  answer,
  imageWorld,
  KEY,
  makerCtx,
  memoryOrders,
  memoryUsage,
  noAnswer,
  REQUEST_ID,
} from './test-doubles'

import type { FalRequest } from './fal'
import type { FalAnswer } from './net'
import type { FalPass, FalRelayStore, FalSent } from './relay-store'
import type { FalModuleDeps } from './relay-module'
import type { FalRelayRouteDeps } from './relay-routes'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const BOT = { teamId: 'team-1', sessionId: 'bot-1', userId: '64b5f1c2e4b0a1d2c3e4f501' }
const OTHER = '64b5f1c2e4b0a1d2c3e4f502'
const MODEL = 'kling/v4.5-preview/reference-to-video'
const APP = 'kling/v4.5-preview'
const BODY = JSON.stringify({ prompt: 'Uma feira ao amanhecer', duration: 5 })
const tokens: Record<string, object> = {
  app: { user: { id: BOT.userId }, sessionId: 'app' },
  other: { user: { id: OTHER }, sessionId: 'app-2' },
  bot: { user: { id: BOT.userId }, cliToken: { kind: 'personal', botSessionId: BOT.sessionId } },
  run: { user: { id: BOT.userId }, agentRun: true },
}

useReservedBoundary(noReservedBots)
useIdentity({ authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never) })

function memoryRelay() {
  const passes = new Map<string, FalPass>()
  const rows = new Map<string, FalSent>()
  const store: FalRelayStore = {
    give: async (pass) => {
      for (const old of passes.values())
        if (pass.digests.length && old.botId === pass.botId && old.state === 'waiting')
          passes.set(old._id, { ...old, state: 'replaced' })
      passes.set(pass._id, pass)
    },
    pass: async (id, now) => {
      const pass = passes.get(id)

      return pass && pass.validUntil > now ? pass : null
    },
    show: async (id, item) => {
      const pass = passes.get(id)

      if (pass?.state === 'waiting' && !pass.items.some(({ digest }) => digest === item.digest))
        passes.set(id, { ...pass, items: [...pass.items, item] })
    },
    batch: async (batchId) => [...passes.values()].find((one) => one.batchId === batchId) ?? null,
    decide: async (batchId, state, now, also) => {
      const pass = [...passes.values()].find((one) => one.batchId === batchId)

      if (pass?.state !== 'waiting' || pass.validUntil <= now) return null
      const decided = { ...pass, state, ...also }

      passes.set(pass._id, decided)

      return decided
    },
    begin: async (sent) => !rows.has(sent._id) && Boolean(rows.set(sent._id, sent)),
    unsent: async (id) => {
      rows.delete(id)
    },
    accepted: async (id, requestId) => {
      rows.set(id, { ...rows.get(id)!, requestId })
    },
    sent: async (botId, requestId) =>
      [...rows.values()].find((row) => row.botId === botId && row.requestId === requestId) ?? null,
  }

  return { passes, rows, store }
}

const newWorld = () => {
  const usage = memoryUsage()

  return { ...imageWorld(BOT, { orders: memoryOrders(), usage }), usage: usage.days }
}
let world = newWorld()
let relay = memoryRelay()
let calls: FalRequest[] = []
let estimates: FalRequest[] = []
/** What fal.ai says one request costs, in dollars; null when it cannot tell. */
let price: string | null = '1.10700'
const taken = (_request: FalRequest): FalAnswer => answer(200, { request_id: REQUEST_ID })
let fal = taken
let limit = 3
let deps: FalRelayRouteDeps & FalModuleDeps

beforeEach(() => {
  world = newWorld()
  relay = memoryRelay()
  calls = []
  estimates = []
  price = '1.10700'
  limit = 3
  fal = taken
  deps = {
    ...world.deps,
    relay: relay.store,
    requestsPerDay: () => limit,
    choices: {
      bots: () => Promise.resolve(world.state.bots),
      allowBot: async (_userId, botId, allowed) => {
        world.state.bots = allowed ? [botId] : []
      },
    },
    http: async (request) => {
      if (request.url.startsWith('https://api.fal.ai/')) {
        estimates.push(request)

        return answer(200, {
          currency: 'USD',
          status: price ? 'complete' : 'partial',
          confidence: price ? 'exact' : 'unavailable',
          cost_total: price,
        })
      }
      calls.push(request)

      return fal(request)
    },
    ownerPost: () => Promise.resolve(false),
    queueUrl: () => 'https://api.example.test/mexerica-fal/queue',
  }
})

async function use(args: Record<string, unknown>, ctx: PreviewToolContext = makerCtx(BOT)) {
  const module = await falToolModuleWith(ctx, deps)
  const result = (await module.handlers(ctx)[FAL_TOOL]?.(args)) as
    { isError?: boolean; content: { text: string }[] } | undefined

  return { error: result?.isError === true, text: result?.content[0]?.text ?? '' }
}
const listed = async (ctx = makerCtx(BOT)) =>
  (await falToolModuleWith(ctx, deps)).definitions.length

async function askedPass(digests = [falDigest(MODEL, BODY)], ctx = makerCtx(BOT)) {
  const { pass } = JSON.parse((await use({ digests }, ctx)).text) as { pass: string }

  return pass.split('#')[1]!
}

/** A pass whose batch the person already approved. */
async function passFor(...asked: Parameters<typeof askedPass>) {
  const token = await askedPass(...asked)
  const [pass] = [...relay.passes.values()].slice(-1)

  relay.passes.set(pass!._id, { ...pass!, state: 'approved' })

  return token
}

async function ask(method: string, path: string, authorization: string, body?: string) {
  const response = await createFalRelayRoutes(deps, requireAuth)
    .onError(errorHandler)
    .request(path, {
      method,
      headers: { Authorization: authorization },
      ...(body === undefined ? {} : { body }),
    })
  const text = await response.text()

  return {
    status: response.status,
    text,
    body: JSON.parse(text) as Record<string, unknown> & { error?: { code: string } },
  }
}
const send = (pass: string, body = BODY, model = MODEL) =>
  ask('POST', `/queue/${model}`, `Key ${pass}`, body)

describe('the tool', () => {
  test('is listed only for the maker, with a working key and this Bot let in', async () => {
    expect(await listed()).toBe(1)
    expect(await listed(makerCtx(BOT, { userId: OTHER }))).toBe(0)
    world.state.bots = []
    expect(await listed()).toBe(0)
    expect((await use({})).text).toStartWith('image_not_allowed')
    world.state.bots = [BOT.sessionId]
    world.state.key = null
    expect(await listed()).toBe(0)
    expect((await use({})).text).toStartWith('image_key_missing')
  })

  test('gives no pass in an automation, nor in a turn someone else drives', async () => {
    for (const other of [
      { turnOrigin: 'trigger' as const, turnHuman: false },
      { userId: OTHER },
      { conversationOwnerUserId: OTHER },
    ]) {
      const ctx = makerCtx(BOT, other)
      const { handlers } = await falToolModuleWith(makerCtx(BOT), deps)
      const result = (await handlers(ctx)[FAL_TOOL]?.({})) as { content: { text: string }[] }

      expect(result.content[0]!.text).toStartWith('fal_owner_only')
    }
    expect(relay.passes.size).toBe(0)
  })

  test('counts as outside work, and no meeting runs it', () => {
    expect(OUTSIDE_TOOLS.has(FAL_TOOL)).toBe(true)
    expect(isMeetingSafeTool(FAL_TOOL)).toBe(false)
  })

  test('never answers with the key, and keeps only the hash of the pass', async () => {
    const { text } = await use({ digests: [falDigest(MODEL, BODY)] })
    const pass = (JSON.parse(text) as { pass: string }).pass.split('#')[1]!

    expect(text).not.toContain(KEY)
    expect(JSON.stringify([...relay.passes.values()])).not.toContain(pass)
    expect(JSON.stringify(world.logs)).not.toContain(pass)
  })

  test('draws the card of a batch, without the pass, and none to only follow', async () => {
    const pass = await askedPass([])

    expect(world.frames).toHaveLength(0)
    const next = await askedPass()
    const [{ batchId }] = [...relay.passes.values()].slice(-1) as [FalPass]

    expect(world.frames[0]).toMatchObject({
      toolName: FAL_CARD,
      input: { mexericaFalBatch: { batchId } },
    })
    expect(JSON.stringify(world.frames)).not.toContain(next)
    expect((await ask('GET', '/queue/pass', `Key ${pass}`)).body).toEqual({
      digests: [],
      state: 'approved',
    })
  })
})

describe('approving a batch', () => {
  const other = JSON.stringify({ prompt: 'Outra feira', duration: 45, image_urls: ['data:a,b'] })
  const both = [falDigest(MODEL, BODY), falDigest(MODEL, other)]
  const show = (pass: string, body = BODY, model = MODEL) =>
    ask('POST', `/queue/pass/${model}`, `Key ${pass}`, body)
  const card = () => `/batches/${[...relay.passes.values()].at(-1)!.batchId}`
  const see = async (at = card()) => (await ask('GET', at, 'Bearer app')).body
  const decide = (what: string, digest: unknown, token = 'app', at = card()) =>
    ask('POST', `${at}/${what}`, `Bearer ${token}`, JSON.stringify({ digest }))
  const nothingWent = async (pass: string, code: string) => {
    expect((await send(pass)).body.error?.code).toBe(code)
    expect(calls).toHaveLength(0)
  }

  test('the card says what each request is and costs, and only the yes lets them out', async () => {
    const pass = await askedPass(both)

    expect(await see()).toMatchObject({ state: 'preparing', count: 2, costUsd: null, items: [] })
    await show(pass)
    const early = await see()

    expect(early.state).toBe('preparing')
    expect((await decide('approve', early.digest)).body.error?.code).toBe('fal_batch_changed')
    await show(pass, other)
    await show(pass, other)
    const shown = await see()

    expect(shown).toMatchObject({
      state: 'waiting',
      count: 2,
      costUsd: 2.214,
      items: [
        { model: MODEL, prompt: 'Uma feira ao amanhecer', files: 0 },
        { model: MODEL, prompt: 'Outra feira', files: 1 },
      ],
    })
    await nothingWent(pass, 'fal_waiting_approval')
    expect((await decide('approve', shown.digest)).body.state).toBe('approved')
    expect((await send(pass)).status).toBe(200)
    expect((await send(pass, other)).status).toBe(200)
    expect((await send(pass)).body.error?.code).toBe('fal_already_sent')
    expect(calls).toHaveLength(2)
  })

  test('the price is asked without the text or the files, and a missing one is said', async () => {
    const pass = await askedPass(both)

    await show(pass, other)
    expect(estimates[0]!.body).toContain('"duration":45')
    expect(estimates[0]!.body).not.toContain('feira')
    expect(estimates[0]!.body).not.toContain('data:')
    price = null
    await show(pass)
    expect(await see()).toMatchObject({ state: 'waiting', costUsd: null })
  })

  test('every text is on the card, wherever it is and however it begins', async () => {
    const body = JSON.stringify({
      prompt: ['First shot', 'Second shot'],
      text: 'Data: 30 de dezembro. O mercado abre cedo.',
      link: 'https: this is not an address',
      image_url: 'https://files.example.com/a.png',
    })
    const pass = await askedPass([falDigest(MODEL, body)])

    await show(pass, body)
    const [item] = (await see()).items as { files: number; settings: object[] }[]

    expect(item).toMatchObject({ files: 1 })
    expect(item!.settings).toEqual([
      { name: 'prompt', value: '["First shot","Second shot"]' },
      { name: 'text', value: 'Data: 30 de dezembro. O mercado abre cedo.' },
      { name: 'link', value: 'https: this is not an address' },
      { name: 'image_url', value: '[file]' },
    ])
  })

  test('a key in any field is refused, and neither kept nor sent to be priced', async () => {
    const secret = `ghp_${'a1B2'.repeat(9)}`

    for (const extra of [{ hf_token: secret }, { loras: [{ note: secret }] }]) {
      const body = JSON.stringify({ prompt: 'Uma feira', ...extra })
      const pass = await askedPass([falDigest(MODEL, body)])

      expect((await show(pass, body)).body.error?.code).toBe('fal_secret')
    }
    expect(JSON.stringify([...relay.passes.values()])).not.toContain(secret)
    expect(estimates).toHaveLength(0)
  })

  test('only what sets the price is told to be priced; other words are only counted', async () => {
    const body = JSON.stringify({
      input: 'Guilherme',
      names: ['Maria'],
      resolution: '1080p',
      duration: '5',
    })
    const pass = await askedPass([falDigest(MODEL, body)])

    await show(pass, body)
    expect(JSON.parse(estimates[0]!.body!)).toEqual({
      items: [
        {
          endpoint_id: MODEL,
          input: { input: 'xxxxxxxxx', names: ['xxxxx'], resolution: '1080p', duration: '5' },
        },
      ],
    })
  })

  test('nobody but the person approves: not the Bot, its run, its pass or anyone else', async () => {
    const pass = await askedPass()

    await show(pass)
    const { digest } = await see()

    for (const token of ['bot', 'run'])
      expect((await decide('approve', digest, token)).status).toBe(403)
    expect((await decide('approve', digest, 'other')).status).toBe(404)
    expect((await decide('approve', digest, pass)).status).toBe(401)
    expect((await ask('GET', card(), 'Bearer other')).status).toBe(404)
    await nothingWent(pass, 'fal_waiting_approval')
  })

  test('refused, expired or replaced by another batch, nothing goes out', async () => {
    let pass = await askedPass()

    await show(pass)
    const { digest } = await see()

    expect((await decide('refuse', digest)).body.state).toBe('refused')
    expect((await decide('approve', digest)).body.state).toBe('refused')
    await nothingWent(pass, 'fal_batch_refused')

    pass = await askedPass()
    await show(pass)
    const replaced = card()
    const old = await see()

    await askedPass(both)
    expect((await see(replaced)).state).toBe('replaced')
    expect((await decide('approve', old.digest, 'app', replaced)).body.state).toBe('replaced')
    await nothingWent(pass, 'fal_batch_refused')

    pass = await askedPass()
    await show(pass)
    const late = await see()

    world.pass(PASS_TTL_MS)
    expect((await see()).state).toBe('expired')
    expect((await decide('approve', late.digest)).body.error?.code).toBe('fal_batch_expired')
    await nothingWent(pass, 'fal_pass_invalid')
  })

  test('a yes covers only that content, and never another digest', async () => {
    const pass = await askedPass()

    await show(pass)
    expect((await show(pass, other)).body.error?.code).toBe('fal_not_approved')
    expect((await decide('approve', 'f'.repeat(64))).body.error?.code).toBe('fal_batch_changed')
    await decide('approve', (await see()).digest)
    expect((await send(pass, other)).body.error?.code).toBe('fal_not_approved')
    expect(calls).toHaveLength(0)
  })

  test('showing never sends, even once approved', async () => {
    const pass = await passFor()

    expect((await show(pass)).status).toBe(200)
    expect(calls).toHaveLength(0)
  })

  test('holds the limit of the day, and a batch over it takes nothing', async () => {
    const approve = async (...bodies: string[]) => {
      const pass = await askedPass(bodies.map((body) => falDigest(MODEL, body)))

      for (const body of bodies) await show(pass, body)

      return decide('approve', (await see()).digest)
    }

    limit = 1
    expect((await approve(BODY, other)).body.error?.code).toBe('fal_daily_limit')
    expect((await approve(BODY)).body.state).toBe('approved')
    expect((await approve(other)).body.error?.code).toBe('fal_daily_limit')
  })

  test('two taps at once approve, and count, once', async () => {
    const pass = await askedPass()

    await show(pass)
    const { digest } = await see()
    const taps = await Promise.all([decide('approve', digest), decide('approve', digest)])

    expect(taps.map(({ body }) => body.state)).toEqual(['approved', 'approved'])
    expect([...world.usage.values()]).toEqual([1])
  })

  test('taking the Agent out stops a card already open', async () => {
    const pass = await askedPass()

    await show(pass)
    const { digest } = await see()

    world.state.bots = []
    expect((await decide('approve', digest)).body.error?.code).toBe('fal_not_allowed')
  })

  test('what is too long to show is not taken', async () => {
    const long = JSON.stringify({ prompt: 'a', text: 'b'.repeat(60_001) })
    const pass = await askedPass([falDigest(MODEL, long)])

    expect((await show(pass, long)).body.error?.code).toBe('fal_input_invalid')
    expect(await see()).toMatchObject({ state: 'preparing' })
  })
})

describe('sending', () => {
  test('goes out once, as written, on the saved key, and answers as the queue does', async () => {
    const pass = await passFor()
    const sent = await send(pass)
    const at = `https://queue.fal.run/${APP}/requests/${REQUEST_ID}`

    expect(sent.status).toBe(200)
    expect(sent.body).toEqual({
      request_id: REQUEST_ID,
      response_url: at,
      status_url: `${at}/status`,
      cancel_url: `${at}/cancel`,
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ url: `https://queue.fal.run/${MODEL}`, body: BODY })
    expect(calls[0]!.headers.Authorization).toBe(`Key ${KEY}`)
    expect((await send(pass)).body.error?.code).toBe('fal_already_sent')
    // Nor with another pass of the same message.
    expect((await send(await passFor())).body.error?.code).toBe('fal_already_sent')
    expect(calls).toHaveLength(1)
  })

  test('refuses what the pass was not given for, without reaching fal.ai', async () => {
    const pass = await passFor()

    expect((await send(pass, BODY.replace('5', '45'))).body.error?.code).toBe('fal_not_approved')
    expect((await send(pass, BODY, 'openai/gpt-image-2.6/flare/edit')).status).toBe(403)
    expect((await send('x'.repeat(43))).body.error?.code).toBe('fal_pass_invalid')
    expect((await send(KEY)).status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  test('refuses another address, a body that is not an object and a text with a key in it', async () => {
    const secret = JSON.stringify({ prompt: `use ghp_${'a1B2'.repeat(9)}` })

    for (const [model, body, code] of [
      ['a/b/requests/c', BODY, 'fal_input_invalid'],
      ['workflows/ana/filme', BODY, 'fal_input_invalid'],
      ['comfy/ana/filme', BODY, 'fal_input_invalid'],
      ['a/%2e%2e%2fb', BODY, 'fal_input_invalid'],
      [MODEL, '[1]', 'fal_input_invalid'],
      [MODEL, secret, 'fal_secret'],
    ] as const) {
      const pass = await passFor([falDigest(decodeURIComponent(model), body)])

      limit += 1
      expect((await send(pass, body, model)).body.error?.code).toBe(code)
    }
    expect(calls).toHaveLength(0)
  })

  test('a pass stops when it expires, the Bot is taken out, the key goes or the switch is off', async () => {
    const pass = await passFor()

    world.state.bots = []
    expect((await send(pass)).body.error?.code).toBe('fal_not_allowed')
    world.state.bots = [BOT.sessionId]
    const key = world.state.key

    world.state.key = null
    expect((await send(pass)).body.error?.code).toBe('fal_key_missing')
    world.state.key = key
    world.state.leaving = true
    expect((await send(pass)).status).toBe(403)
    world.state.leaving = false
    world.state.settings = { ...world.state.settings, enabled: false }
    expect((await send(pass)).status).toBe(404)
    world.state.settings = { ...world.state.settings, enabled: true }
    world.pass(PASS_TTL_MS)
    expect((await send(pass)).body.error?.code).toBe('fal_pass_invalid')
    expect(calls).toHaveLength(0)
  })

  test('in doubt it is never sent again; surely not taken, it can be', async () => {
    const pass = await passFor()

    fal = () => noAnswer(false)
    expect((await send(pass)).body.error?.code).toBe('fal_unreachable')
    fal = () => answer(403, { detail: 'Exhausted balance' })
    expect((await send(pass)).body.error?.code).toBe('fal_refused')
    fal = () => noAnswer(true)
    expect((await send(pass)).body.error?.code).toBe('fal_uncertain')
    fal = taken
    expect((await send(pass)).body.error?.code).toBe('fal_already_sent')
    expect(calls).toHaveLength(3)
  })

  test('a key fal.ai refuses is marked, so Settings says so', async () => {
    const pass = await passFor()

    fal = () => answer(401, {})
    expect((await send(pass)).body.error?.code).toBe('fal_key_refused')
    expect(world.state.key?.status).toBe('invalid')
  })
})

describe('following', () => {
  const at = `/queue/${APP}/requests/${REQUEST_ID}`

  test('a later pass of the same Bot reads and cancels what it sent', async () => {
    await send(await passFor())
    const pass = `Key ${await passFor([], makerCtx(BOT, { turnKey: 'turn-2' }))}`

    fal = ({ url, method }) =>
      method === 'PUT'
        ? answer(202, { status: 'CANCELLATION_REQUESTED' })
        : answer(200, url.endsWith('/status') ? { status: 'IN_QUEUE' } : { video: { url: 'x' } })
    expect((await ask('GET', `${at}/status`, pass)).body).toEqual({ status: 'IN_QUEUE' })
    expect((await ask('GET', at, pass)).body).toEqual({ video: { url: 'x' } })
    expect((await ask('PUT', `${at}/cancel`, pass)).status).toBe(202)
    expect(calls.slice(1).every(({ url }) => url.startsWith('https://queue.fal.run/'))).toBe(true)
  })

  test('nobody asks about a request the Bot did not send, nor under another address', async () => {
    const pass = `Key ${await passFor()}`

    expect((await ask('GET', at, pass)).status).toBe(404)
    await send(pass.slice(4))
    expect((await ask('GET', at.replace(APP, 'fal-ai/flux'), pass)).status).toBe(404)
    expect(calls).toHaveLength(1)
  })

  test('an answer that carries the key, or is not JSON, is not passed on', async () => {
    const pass = await passFor()

    await send(pass)
    for (const body of [{ echo: KEY }, new TextEncoder().encode('<html>')]) {
      fal = () => answer(200, body)
      const read = await ask('GET', at, `Key ${pass}`)

      expect(read.body.error?.code).toBe('fal_answer_invalid')
      expect(read.text).not.toContain(KEY)
    }
  })
})

describe('letting a Bot in', () => {
  const at = `/grants/${BOT.teamId}/${BOT.sessionId}`
  const yes = JSON.stringify({ allowed: true })

  test('is the maker’s own, from the signed-in app, and can be taken back', async () => {
    world.state.bots = []
    expect((await ask('GET', at, 'Bearer app')).body).toEqual({
      botId: BOT.sessionId,
      allowed: false,
      key: true,
      perDay: 3,
    })
    expect((await ask('PUT', at, 'Bearer app', yes)).body).toMatchObject({ allowed: true })
    expect((await ask('GET', '/grants', 'Bearer app')).body).toEqual({
      bots: [BOT.sessionId],
      perDay: 3,
    })
    expect(
      (await ask('PUT', at, 'Bearer app', JSON.stringify({ allowed: false }))).body,
    ).toMatchObject({ allowed: false })
  })

  test('is refused to the Bot itself, to anyone else and to a broken request', async () => {
    world.state.bots = []
    for (const token of ['bot', 'run'])
      expect((await ask('PUT', at, `Bearer ${token}`, yes)).status).toBe(403)
    expect((await ask('PUT', at, 'Bearer other', yes)).status).toBe(404)
    expect((await ask('GET', at, 'Bearer other')).status).toBe(404)
    expect((await ask('PUT', at, 'Bearer app', '{}')).status).toBe(422)
    expect(world.state.bots).toEqual([])
  })
})
