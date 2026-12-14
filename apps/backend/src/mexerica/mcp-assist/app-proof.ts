import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

import { Aes256Gcm, CipherSuite, DhkemX25519HkdfSha256, HkdfSha256 } from '@hpke/core'
import { z } from 'zod'

const purpose = Buffer.from('mexerica-mcp-device-possession/v1')
const suite = new CipherSuite({
  kem: new DhkemX25519HkdfSha256(),
  kdf: new HkdfSha256(),
  aead: new Aes256Gcm(),
})
const field = z.string().min(1).max(2048)
const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const schema = z.strictObject({
  productOrigin: field,
  userId: field,
  teamId: field,
  appSessionId: field,
  installationId: field,
  deviceId: field,
  botId: field,
  sessionId: field,
  requestId: field,
  executionId: field,
  grantId: field,
  serverId: field,
  revision: field,
  resource: field,
  issuer: field,
  scopes: z
    .array(
      z
        .string()
        .max(128)
        .regex(/^(?:[\w.-]+:)*read$/u),
    )
    .min(1)
    .max(100)
    .refine((scopes) => new Set(scopes).size === scopes.length),
  profile: field,
  fingerprint: digest,
  actionHash: digest,
  replicaId: field,
})

export type ProofContext = z.infer<typeof schema>

function aad(c: ProofContext, id: string, deadline: number) {
  return Buffer.from(
    JSON.stringify([
      id,
      deadline,
      c.productOrigin,
      c.userId,
      c.teamId,
      c.appSessionId,
      c.installationId,
      c.deviceId,
      c.botId,
      c.sessionId,
      c.requestId,
      c.executionId,
      c.grantId,
      c.serverId,
      c.revision,
      c.resource,
      c.issuer,
      c.scopes,
      c.profile,
      c.fingerprint,
      c.actionHash,
      c.replicaId,
    ]),
  )
}

type Pending = { nonce: Buffer; bound: Buffer; deadline: number; cancel: () => void }

export function appProofChannel(replicaId: string, now: () => number = Date.now) {
  const pending = new Map<string, Pending>()
  let closed = false

  async function issue(input: ProofContext, confirmedKey: Buffer, signal: AbortSignal) {
    const context = schema.parse(input)
    const valid = () =>
      !closed && !signal.aborted && context.replicaId === replicaId && pending.size < 128

    if (!valid() || confirmedKey.length !== 32) throw new Error('MCP device unavailable')
    const id = randomUUID()
    const deadline = now() + 30_000
    const bound = aad(context, id, deadline)
    const nonce = randomBytes(32)

    try {
      const recipientPublicKey = await suite.kem.deserializePublicKey(confirmedKey)
      const { enc, ct } = await suite.seal({ recipientPublicKey, info: purpose }, nonce, bound)

      if (!valid() || now() >= deadline) throw new Error('MCP device unavailable')
      const timer = setTimeout(cancel, deadline - now())

      function cancel() {
        pending.delete(id)
        nonce.fill(0)
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
      }
      timer.unref()
      pending.set(id, { nonce, bound, deadline, cancel })
      signal.addEventListener('abort', cancel, { once: true })

      return {
        id,
        deadline,
        sealed: Buffer.concat([Buffer.from(enc), Buffer.from(ct)]).toString('base64'),
      }
    } catch {
      nonce.fill(0)
      throw new Error('MCP device unavailable')
    }
  }

  function take(input: ProofContext, id: string, value: unknown) {
    const entry = pending.get(id)

    if (!entry) return false
    pending.delete(id)
    try {
      const parsed = schema.safeParse(input)

      if (
        !parsed.success ||
        now() >= entry.deadline ||
        closed ||
        typeof value !== 'string' ||
        !/^[A-Za-z0-9_-]{43}$/u.test(value) ||
        !entry.bound.equals(aad(parsed.data, id, entry.deadline))
      )
        return false
      const proof = Buffer.from(value, 'base64url')

      try {
        return (
          proof.length === 32 &&
          proof.toString('base64url') === value &&
          timingSafeEqual(entry.nonce, proof)
        )
      } finally {
        proof.fill(0)
      }
    } finally {
      entry.cancel()
    }
  }

  function close() {
    closed = true
    for (const entry of pending.values()) entry.cancel()
  }

  return { issue, take, close }
}

type AppPrincipal = Pick<
  ProofContext,
  | 'productOrigin'
  | 'userId'
  | 'teamId'
  | 'appSessionId'
  | 'installationId'
  | 'deviceId'
  | 'replicaId'
> & {
  kind: string
  live: boolean
  confirmedKey: Buffer
  signal: AbortSignal
}
type Authority = () => AppPrincipal | null

export function exclusiveAppSession(authority: Authority) {
  let channel: ReturnType<typeof appProofChannel> | undefined
  let connection: string | undefined
  let closed = false

  function drop() {
    channel?.close()
    channel = undefined
    connection = undefined
  }
  function current(scope: ProofContext) {
    const principal = authority()

    if (
      closed ||
      !principal ||
      principal.kind !== 'app' ||
      !principal.live ||
      principal.signal.aborted ||
      principal.productOrigin !== scope.productOrigin ||
      principal.userId !== scope.userId ||
      principal.teamId !== scope.teamId ||
      principal.appSessionId !== scope.appSessionId ||
      principal.installationId !== scope.installationId ||
      principal.deviceId !== scope.deviceId ||
      principal.replicaId !== scope.replicaId ||
      principal.confirmedKey.length !== 32
    ) {
      drop()

      return null
    }
    const key = JSON.stringify([
      principal.productOrigin,
      principal.userId,
      principal.teamId,
      principal.appSessionId,
      principal.installationId,
      principal.deviceId,
      principal.replicaId,
      principal.confirmedKey.toString('base64'),
    ])

    if (connection !== key) drop()
    connection = key

    return principal
  }
  async function start(scope: ProofContext) {
    const owner = current(scope)

    if (!owner) throw new Error('App session unavailable')
    channel ??= appProofChannel(owner.replicaId)
    const previous = channel
    const packet = await previous.issue(scope, owner.confirmedKey, owner.signal)

    if (!current(scope) || previous !== channel) throw new Error('App session changed')

    return packet
  }
  function finish(scope: ProofContext, id: string, proof: unknown) {
    return Boolean(current(scope) && channel?.take(scope, id, proof))
  }
  function close() {
    closed = true
    drop()
  }

  return { start, finish, close }
}

const isolatedPlatforms: Readonly<Record<string, boolean>> = Object.freeze({
  darwin: false,
  win32: false,
  linux: false,
  ios: false,
  android: false,
})

export function nativeSession(platform: string, authority: Authority) {
  return isolatedPlatforms[platform] === true ? exclusiveAppSession(authority) : null
}
