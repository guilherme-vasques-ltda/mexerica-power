// Image creation with a stand-in for fal.ai and for the Bot's files: nothing leaves the test.
import type { FalRequest } from './fal'
import type { FalAnswer } from './net'
import type { ImageModuleDeps } from './module'
import type { ImageFile, ImageOrder, ImageOrderStore, ImageUsageStore } from './types'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { StoredVoiceKey, VoiceKeyStore } from '@/mexerica/voice/keys'

export const KEY = 'fixture-fal-key-0123456789'
export const REQUEST_ID = '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b'
export const FILE_URL = 'https://v3b.fal.media/files/b/0a1b2c3d/fixture.jpg'
export const FILE_TOKEN = 'fixture-file-token'
export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
export const PROMPT = 'A basket of mandarins on a wooden table'

export const answer = (status: number, body: unknown): FalAnswer => ({
  ok: true,
  status,
  bytes: body instanceof Uint8Array ? body : new TextEncoder().encode(JSON.stringify(body)),
})
export const noAnswer = (sent: boolean): FalAnswer => ({ ok: false, sent, why: 'network' })

/** Which of fal.ai's calls a request is. */
export function callOf({ url, method }: FalRequest) {
  if (url === 'https://queue.fal.run/fal-ai/flux/schnell') return 'submit'
  if (url.startsWith('https://rest.fal.ai/')) return 'token'
  if (url.endsWith('/status')) return 'status'
  if (method === 'PUT' && url.endsWith('/cancel')) return 'cancel'

  return url.startsWith('https://queue.fal.run/') ? 'result' : 'download'
}
type Call = ReturnType<typeof callOf>

export function memoryOrders(): ImageOrderStore & { rows: Map<string, ImageOrder> } {
  const rows = new Map<string, ImageOrder>()
  const change = (id: string, fits: (row: ImageOrder) => boolean, set: Partial<ImageOrder>) => {
    const row = rows.get(id)

    if (!row || !fits(row)) return Promise.resolve(null)
    const next = { ...row, ...set }

    for (const [name, value] of Object.entries(next) as [string, unknown][])
      if (value === undefined) delete next[name as keyof ImageOrder]
    rows.set(id, next)

    return Promise.resolve(next)
  }
  const none = { leaseId: undefined, leaseUntil: undefined }
  let leases = 0

  return {
    rows,
    create(order) {
      for (const row of rows.values())
        if (row.sessionId === order.sessionId && row.turnKey === order.turnKey)
          return Promise.resolve(false)
      for (const row of rows.values())
        if (row.botId === order.botId && row.state === 'waiting')
          rows.set(row._id, { ...row, state: 'canceled', problem: 'replaced' })
      rows.set(order._id, order)

      return Promise.resolve(true)
    },
    get: (id) => Promise.resolve(rows.get(id) ?? null),
    claim: (id, digest, now, leaseUntil) =>
      change(id, (row) => row.state === 'waiting' && row.digest === digest && row.expiresAt > now, {
        state: 'sending',
        sentAt: now,
        leaseUntil,
      }),
    accepted: (id, requestId, now) =>
      change(id, (row) => ['sending', 'uncertain'].includes(row.state) && !row.requestId, {
        state: 'running',
        requestId,
        leaseUntil: now,
      }),
    end: (id, from, { state, problem, unsent, file }, _now, leaseId) =>
      change(id, (row) => from.includes(row.state) && (!leaseId || row.leaseId === leaseId), {
        state,
        ...none,
        ...(problem ? { problem } : {}),
        ...(file ? { file } : {}),
        ...(unsent ? { sentAt: undefined } : {}),
      }),
    lease: (id, now, until) =>
      change(id, (row) => row.state === 'running' && row.leaseUntil! <= now, {
        leaseId: `lease-${String(++leases)}`,
        leaseUntil: until,
      }),
    async release(id, leaseId, now) {
      await change(id, (row) => row.state === 'running' && row.leaseId === leaseId, {
        leaseId: undefined,
        leaseUntil: now,
      })
    },
    savingVerified: async (id, leaseId, file) =>
      (await change(id, (row) => row.state === 'running' && row.leaseId === leaseId, {
        file,
        verifiedFileId: file.id,
      })) !== null,
    async strand(now) {
      let count = 0

      for (const row of rows.values())
        if (row.state === 'sending' && row.leaseUntil! <= now) {
          await change(row._id, () => true, { state: 'uncertain', ...none })
          count++
        }

      return count
    },
    due: (now) =>
      Promise.resolve(
        [...rows.values()]
          .filter((row) => row.state === 'running' && row.leaseUntil! <= now)
          .map((row) => row._id),
      ),
  }
}

/** Reversible and unsealed: a test reads back what it stored. */
export const fakeSealer = {
  seal: (plaintext: string) => ({
    v: 1 as const,
    alg: 'A256GCM' as const,
    keyId: 'test',
    iv: '',
    authTag: '',
    ciphertext: Buffer.from(plaintext).toString('base64'),
  }),
  open: (envelope: { ciphertext: string }) => Buffer.from(envelope.ciphertext, 'base64').toString(),
}

export function memoryUsage(): ImageUsageStore & { days: Map<string, number> } {
  const days = new Map<string, number>()

  return {
    days,
    reserve: (bot, day, limit) => {
      const id = `${bot.sessionId}:${day}`
      const count = days.get(id) ?? 0

      if (count >= limit) return Promise.resolve(false)
      days.set(id, count + 1)

      return Promise.resolve(true)
    },
    release: (bot, day) => {
      const id = `${bot.sessionId}:${day}`

      days.set(id, (days.get(id) ?? 1) - 1)

      return Promise.resolve()
    },
  }
}

export type Stores = { orders: ImageOrderStore; usage: ImageUsageStore }

/** One maker, one Bot let in with a working key, and a fal.ai that finishes at once. */
export function imageWorld(
  bot: { teamId: string; sessionId: string; userId: string },
  stores: Stores = { orders: memoryOrders(), usage: memoryUsage() },
) {
  const calls: FalRequest[] = []
  const logs: unknown[] = []
  const frames: Record<string, unknown>[] = []
  const saved = new Map<string, { file: ImageFile; bytes: Uint8Array }>()
  const held = new Set<string>()
  const key: StoredVoiceKey = {
    userId: bot.userId,
    provider: 'fal',
    secret: fakeSealer.seal(KEY),
    revision: 'key-1',
    last4: '6789',
    status: 'ok',
    checkedAt: new Date(),
    updatedAt: new Date(),
  }
  const state = {
    settings: { enabled: true, perDay: 3 },
    now: new Date('2026-12-22T12:00:00Z'),
    key: key as StoredVoiceKey | null,
    bots: [bot.sessionId],
    owned: true,
    leaving: false,
    room: true,
    full: false,
    checks: 30,
    answers: {
      submit: () => answer(200, { request_id: REQUEST_ID, status_url: 'https://evil.example/x' }),
      status: () => answer(200, { status: 'COMPLETED' }),
      result: () => answer(200, { images: [{ url: FILE_URL }], has_nsfw_concepts: [false] }),
      token: () => answer(200, { token: FILE_TOKEN }),
      download: () => answer(200, JPEG),
      cancel: () => answer(202, { status: 'CANCELLATION_REQUESTED' }),
    } as Record<Call, () => FalAnswer | Promise<FalAnswer>>,
  }
  const keys: VoiceKeyStore = {
    list: () => Promise.resolve(state.key ? [state.key] : []),
    get: (userId) => Promise.resolve(userId === bot.userId ? state.key : null),
    put: (entry) => {
      state.key = entry

      return Promise.resolve()
    },
    mark: (_userId, _provider, revision, status, checkedAt) => {
      if (state.key?.revision !== revision) return Promise.resolve(false)
      state.key = { ...state.key, status, checkedAt }

      return Promise.resolve(true)
    },
    remove: () => {
      state.key = null

      return Promise.resolve(true)
    },
    reserve: () => Promise.resolve(state.checks-- > 0),
  }
  const deps: ImageModuleDeps = {
    settings: () => state.settings,
    owned: () => Promise.resolve(state.owned),
    deletionPending: () => Promise.resolve(state.leaving),
    choices: { bots: () => Promise.resolve(state.bots) },
    keys,
    sealer: fakeSealer,
    ...stores,
    files: {
      room: () => Promise.resolve(state.room),
      async save(_bot, { name, type, bytes }, begun) {
        if (state.full) return 'no_space'
        const file = { id: crypto.randomUUID(), name, type }

        if (!(await begun(file))) return null
        saved.set(file.id, { file, bytes })

        return file
      },
      saved: (_bot, { id }) => Promise.resolve(saved.has(id) && !held.has(id)),
      holdUnverified: (_bot, { id }) => {
        held.add(id)

        return Promise.resolve()
      },
      drop: (_bot, { id }) => {
        saved.delete(id)

        return Promise.resolve()
      },
    },
    http: async (request) => {
      calls.push(request)

      return state.answers[callOf(request)]()
    },
    log: (...line) => logs.push(line),
    now: () => state.now,
    bot: (sessionId, teamId) =>
      Promise.resolve(sessionId === bot.sessionId && teamId === bot.teamId ? bot : null),
    ownerPost: () => Promise.resolve(false),
    publish: (_ctx, frame) => {
      frames.push(frame)

      return Promise.resolve()
    },
  }
  const count = (call: Call) => calls.filter((request) => callOf(request) === call).length
  const pass = (ms: number) => {
    state.now = new Date(state.now.getTime() + ms)
  }

  return { deps, state, keys, sealer: fakeSealer, calls, logs, frames, saved, held, count, pass }
}

export const makerCtx = (
  bot: { teamId: string; sessionId: string; userId: string },
  overrides: Partial<PreviewToolContext> = {},
): PreviewToolContext => ({
  userId: bot.userId,
  teamId: bot.teamId,
  sessionId: bot.sessionId,
  turnKey: 'turn-1',
  turnOrigin: 'user',
  turnHuman: true,
  locale: 'en',
  ...overrides,
})
