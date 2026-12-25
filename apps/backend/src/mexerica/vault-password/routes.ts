// The Vault password's routes (MEP-1017), under /mexerica-vault/password and announced as
// `vaultPassword` on /mexerica-vault/capabilities; with MEXERICA_VAULT_PASSWORD off, or on an older
// server, they answer 404 and the apps keep approval by another device. Only the person reaches
// them: a Bot, a task or an agent token never does (cli-token-access denies the prefix too).
import { Hono } from 'hono'
import { z } from 'zod'

import { bool } from '@/config/env'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { MAX_DEVICES, MAX_ITEMS } from '@/lib/vault'

import { challengeVaultKey, enrollWithVaultKey } from './enroll'
import { challengeHolder, proveHolder } from './holder'
import { endorseVaultDevice, getVaultPassword, putVaultPassword } from './password'
import { listRecoveryWraps, putRecoveryWraps } from './wraps'

import type { Asker } from './enroll'
import type { Context, MiddlewareHandler } from 'hono'

/** What these routes read of the signed-in caller, as the auth middleware sets it. */
type Caller = {
  Variables: {
    userId: string
    sessionId?: string
    agentRun?: boolean
    cliToken?: { kind: string; botSessionId?: string }
  }
}

/** On unless set to false. */
export const vaultPasswordEnabled = () => bool('MEXERICA_VAULT_PASSWORD', true)

/** The limits every app keeps too (client-contract.json). */
export const KDF_LIMITS = {
  minMemoryKiB: 19_456,
  maxMemoryKiB: 262_144,
  minIterations: 2,
  maxIterations: 10,
  maxParallelism: 4,
}

const base64 = (bytes: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9+/]+={0,2}$/)
    .refine((value) => Buffer.from(value, 'base64').length === bytes, {
      message: `Must be ${String(bytes)} bytes`,
    })
const key = base64(32)
const mac = base64(32)
const id = z.string().uuid()
const kdf = z
  .object({
    name: z.literal('argon2id'),
    memoryKiB: z.number().int().min(KDF_LIMITS.minMemoryKiB).max(KDF_LIMITS.maxMemoryKiB),
    iterations: z.number().int().min(KDF_LIMITS.minIterations).max(KDF_LIMITS.maxIterations),
    parallelism: z.number().int().min(1).max(KDF_LIMITS.maxParallelism),
  })
  .strict()
const endorsement = z.object({ deviceId: id, mac }).strict()
// AES-256-GCM over the Vault key's 32-byte private half: 12-byte nonce, ciphertext and tag.
const sealed = base64(60)
const itemName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/)
const itemRef = z
  .object({ target: z.literal('item'), ref: itemName, revision: z.string().datetime() })
  .strict()
const entryRef = z
  .object({
    target: z.literal('entry'),
    ref: id.regex(/^[0-9a-f-]+$/),
    revision: z.string().regex(/^[1-9]\d{0,15}$/),
  })
  .strict()
const wrapped = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/)
const wrap = z.discriminatedUnion('target', [
  itemRef.extend({ wrapped }),
  entryRef.extend({ wrapped }),
])
const passwordBody = z
  .object({
    kind: z.enum(['password', 'generated']),
    kdf,
    salt: base64(16),
    publicKey: key,
    sealed,
    previous: id.nullable(),
    endorsements: z.array(endorsement).min(1).max(MAX_DEVICES),
    wraps: z.array(wrap).max(MAX_ITEMS).optional(),
    unopened: z
      .array(z.discriminatedUnion('target', [itemRef, entryRef]))
      .max(MAX_ITEMS)
      .optional(),
  })
  .strict()

/** The person, in a sign-in session or with their own CLI token: never a Bot, a task or an agent. */
export function askerOf(c: Context<Caller>): Asker & { sessionId?: string } {
  if (!vaultPasswordEnabled()) throw new AppError(404, 'not_found', 'Not found')
  const cliToken = c.get('cliToken')
  const sessionId = c.get('sessionId')
  const userId = c.get('userId')

  if (c.get('agentRun') || cliToken?.kind === 'agent' || cliToken?.botSessionId)
    throw new AppError(403, 'vault_entry_person_only', 'Only the person can do this')
  if (!sessionId && cliToken?.kind !== 'personal')
    throw new AppError(403, 'vault_entry_person_only', 'Only the person can do this')

  return { userId, key: sessionId ?? `cli-token:${userId}`, sessionId }
}

export function vaultPasswordRoutes(refuseRetired: MiddlewareHandler) {
  return new Hono<Caller>()
    .use('*', async (c, next) => {
      askerOf(c)
      await refuseRetired(c, next)
    })
    .get('/', async (c) => c.json({ password: await getVaultPassword(askerOf(c).userId) }))
    .put('/', zv('json', passwordBody), async (c) => {
      const { userId, sessionId } = askerOf(c)

      return c.json({ password: await putVaultPassword(userId, sessionId, c.req.valid('json')) })
    })
    .post(
      '/endorsements',
      zv('json', z.object({ publicKey: key, deviceId: id, mac }).strict()),
      async (c) => {
        const { userId, sessionId } = askerOf(c)
        const { publicKey, ...one } = c.req.valid('json')

        await endorseVaultDevice(userId, sessionId, publicKey, one)

        return c.body(null, 204)
      },
    )
    .post('/challenge', zv('json', z.object({ deviceId: id }).strict()), async (c) =>
      c.json(await challengeVaultKey(askerOf(c), c.req.valid('json').deviceId), 201),
    )
    .post(
      '/enroll',
      zv('json', z.object({ challengeId: id, answer: mac, endorsement: mac }).strict()),
      async (c) => {
        const { challengeId, answer, endorsement: endorsed } = c.req.valid('json')

        return c.json(await enrollWithVaultKey(askerOf(c), challengeId, answer, endorsed))
      },
    )
    .post('/holder/challenge', zv('json', z.object({ deviceId: id }).strict()), async (c) => {
      const { userId, sessionId } = askerOf(c)

      return c.json(await challengeHolder(userId, sessionId, c.req.valid('json').deviceId), 201)
    })
    .post(
      '/holder/proof',
      zv('json', z.object({ challengeId: id, answer: mac }).strict()),
      async (c) => {
        const { userId, sessionId } = askerOf(c)
        const { challengeId, answer } = c.req.valid('json')

        return c.json(await proveHolder(userId, sessionId, challengeId, answer))
      },
    )
    .get('/wraps', async (c) => c.json(await listRecoveryWraps(askerOf(c).userId)))
    .put(
      '/wraps',
      zv('json', z.object({ publicKey: key, wraps: z.array(wrap).min(1).max(200) }).strict()),
      async (c) => {
        const { userId, sessionId } = askerOf(c)
        const { publicKey, wraps } = c.req.valid('json')

        return c.json(await putRecoveryWraps(userId, sessionId, publicKey, wraps))
      },
    )
}
