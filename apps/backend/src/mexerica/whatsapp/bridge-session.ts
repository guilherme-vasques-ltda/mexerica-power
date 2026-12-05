import { BridgeError } from './bridge-wire'
import { RETIRED_SEQ, sessionAccount } from './session-vault'

import type { SessionVault } from './session-vault'

const MAX_AUTH_KEYS = 64
const MAX_AUTH_VALUE_BYTES = 192 * 1024
const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,64}$/

function isKeyName(value: unknown): value is string {
  // eslint-disable-next-line no-control-regex
  return typeof value === 'string' && /^[^\u0000-\u001f]{1,512}$/.test(value)
}

function validValues(values: unknown): Record<string, string | null> | undefined {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return undefined
  const entries = Object.entries(values as Record<string, unknown>)
  const valid = entries.every(
    ([key, value]) =>
      isKeyName(key) &&
      (value === null ||
        (typeof value === 'string' && Buffer.byteLength(value) <= MAX_AUTH_VALUE_BYTES)),
  )

  return entries.length <= MAX_AUTH_KEYS && valid
    ? (Object.fromEntries(entries) as Record<string, string | null>)
    : undefined
}

export type SessionRequest = {
  account: string
  bot: string
  generation: number
  run: () => Promise<unknown>
}

/** Checks one `auth.*` request from the bridge and returns the vault call it maps to. */
export function sessionRequest(
  vault: SessionVault,
  method: string,
  params: unknown,
): SessionRequest | BridgeError {
  const p = (params ?? {}) as Record<string, unknown>
  const bot = p.account

  if (typeof bot !== 'string' || !ACCOUNT_ID.test(bot)) {
    return new BridgeError('bad_request', 'invalid account')
  }
  const generation = p.generation ?? 0

  if (!Number.isSafeInteger(generation) || (generation as number) < 0) {
    return new BridgeError('bad_request', 'invalid generation')
  }
  const account = sessionAccount(bot, generation as number)

  if (method === 'auth.read') {
    const keys = p.keys

    if (!Array.isArray(keys) || keys.length > MAX_AUTH_KEYS || !keys.every(isKeyName)) {
      return new BridgeError('bad_request', 'invalid keys')
    }

    return {
      account,
      bot,
      generation: generation as number,
      run: async () => ({ values: await vault.read(account, keys) }),
    }
  }
  const seq = p.seq

  if (
    (method === 'auth.write' || method === 'auth.clear') &&
    (!Number.isSafeInteger(seq) || (seq as number) <= 0 || (seq as number) >= RETIRED_SEQ)
  ) {
    return new BridgeError('bad_request', 'invalid sequence')
  }
  if (method === 'auth.write') {
    const values = validValues(p.values)

    if (!values) return new BridgeError('bad_request', 'invalid values')

    return {
      account,
      bot,
      generation: generation as number,
      run: async () => {
        await vault.write(account, values, seq as number)

        return {}
      },
    }
  }
  if (method === 'auth.clear') {
    return {
      account,
      bot,
      generation: generation as number,
      run: async () => {
        await vault.clear(account, seq as number)

        return {}
      },
    }
  }

  return new BridgeError('unknown_method', 'unknown method')
}
