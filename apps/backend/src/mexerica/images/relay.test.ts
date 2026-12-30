// A Bot's own script on its maker's fal.ai key, end to end, with a stand-in for fal.ai.
import { beforeEach, describe, expect, test } from 'bun:test'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { isMeetingSafeTool } from '@/lib/meetings/restricted-profile'
import { OUTSIDE_TOOLS } from '@/mexerica/berga/autopilot-turn-tools'
import { requireAuth } from '@/middleware/auth'

import { falDigest, PASS_TTL_MS } from './relay'
import { FAL_TOOL, falToolModuleWith } from './relay-module'
import { createFalRelayRoutes } from './relay-routes'
import { answer, imageWorld, KEY, makerCtx, noAnswer, REQUEST_ID } from './test-doubles'

import type { FalRequest } from './fal'
import type { FalAnswer } from './net'
import type { FalPass, FalRelayStore, FalSent } from './relay-store'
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
      passes.set(pass._id, pass)
    },
    pass: async (id, now) => {
      const pass = passes.get(id)

      return pass && pass.expiresAt > now ? pass : null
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

let world = imageWorld(BOT)
let relay = memoryRelay()
let calls: FalRequest[] = []
const taken = (_request: FalRequest): FalAnswer => answer(200, { request_id: REQUEST_ID })
let fal = taken
let limit = 3
let deps: FalRelayRouteDeps & { ownerPost: () => Promise<boolean>; queueUrl: () => string }

beforeEach(() => {
  world = imageWorld(BOT)
  relay = memoryRelay()
  calls = []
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

async function passFor(digests = [falDigest(MODEL, BODY)], ctx = makerCtx(BOT)) {
  const { pass } = JSON.parse((await use({ digests }, ctx)).text) as { pass: string }

  return pass.split('#')[1]!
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

  test('holds the limit of the day, and a request refused by it takes nothing', async () => {
    limit = 2
    const three = ['a', 'b', 'c'].map((text) => falDigest(MODEL, text))

    expect((await use({ digests: three })).text).toStartWith('fal_daily_limit')
    expect((await use({ digests: three.slice(1) })).error).toBe(false)
    expect((await use({ digests: three.slice(0, 1) })).text).toStartWith('fal_daily_limit')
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
