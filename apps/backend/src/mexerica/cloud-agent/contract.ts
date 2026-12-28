// What a machine sends. It never names itself: the server knows it by the key that signed.

import { z } from 'zod'

/** Outside /agent, whose sign-in gate would refuse a machine that has no session. */
export const CLOUD_AGENT_PATH = '/cloud-machines'
export const AGENT_PROTOCOL = 1
export const MIN_AGENT_VERSION = '0.40.0'
export const SIGNAL_INTERVAL_SECONDS = 30
export const SIGNAL_MAX_SKEW_MS = 60_000
export const ENROLLMENT_TTL_MS = 10 * 60_000
export const ENROLLMENT_CODE_PREFIX = 'nbm_'
/** Signed together with the exact body, so the key signs nothing else. */
export const SIGNAL_DOMAIN = 'mexerica-machine-signal:v1\n'

/** A raw Ed25519 public key in base64url. */
export const publicKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

export const enrollSchema = z.strictObject({
  code: z.string().max(100).startsWith(ENROLLMENT_CODE_PREFIX),
  publicKey: publicKeySchema,
})

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)

export const signalSchema = z.strictObject({
  protocol: count,
  agentVersion: z.string().max(32),
  sentAt: count,
  os: z.strictObject({ id: z.string().max(32), version: z.string().max(32) }),
  arch: z.string().max(32),
  vcpus: count,
  memoryBytes: count,
  diskFreeBytes: count,
  rebootRequired: z.boolean(),
})

export type Signal = z.infer<typeof signalSchema>
