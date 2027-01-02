import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

import { isRecord, opaque } from '../../../../src/mexerica/chrome-agent/arguments.ts'
import { MAX_ORIGINS } from '../../../../src/mexerica/chrome-agent/contract.ts'
import { allowedWebUrl, normalizeOrigin } from '../../../mexerica/cua-browser-policy.ts'
import { ownOrigins } from '../../../mexerica/own-desktop.ts'

import type {
  BrowserPolicy,
  PairingInvite,
  PairResponse,
} from '../../../../src/mexerica/chrome-agent/contract.ts'

export const EXTENSION_ID = 'jijgdcdpdgilaipmbdpgmnphjlihneaj'
export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`
const PAIRING_TTL_MS = 60_000
const SESSION_TTL_MS = 15 * 60_000
const secret = () => randomBytes(32).toString('base64url')
const digest = (value: string) => createHash('sha256').update(value).digest()

export const matchesSecret = (candidate: unknown, expected: string): boolean =>
  typeof candidate === 'string' && timingSafeEqual(digest(candidate), digest(expected))

export class ChromePairing {
  private invite?: PairingInvite
  private generation = 0

  issue(port: number): PairingInvite {
    this.clear()
    const invite: PairingInvite = {
      version: 1,
      port,
      secret: secret(),
      expiresAt: Date.now() + PAIRING_TTL_MS,
    }

    this.invite = invite

    return invite
  }

  clear(): void {
    this.generation++
    this.invite = undefined
  }

  async consume(
    raw: unknown,
    approve: (origins: readonly string[]) => Promise<boolean>,
  ): Promise<PairResponse | undefined> {
    const invite = this.invite
    const generation = this.generation

    if (
      !invite ||
      invite.expiresAt <= Date.now() ||
      !isRecord(raw) ||
      raw.version !== 1 ||
      raw.extensionId !== EXTENSION_ID ||
      !opaque(raw.installationId) ||
      !matchesSecret(raw.secret, invite.secret)
    )
      return undefined
    this.invite = undefined
    const policy = requestedPolicy(raw.origins)

    if (
      !policy ||
      !(await approve(policy.allowedOrigins)) ||
      generation !== this.generation ||
      invite.expiresAt <= Date.now()
    )
      return undefined

    return {
      version: 1,
      connectionId: randomUUID(),
      token: secret(),
      expiresAt: Date.now() + SESSION_TTL_MS,
      policy,
    }
  }
}

export function requestedPolicy(value: unknown): BrowserPolicy | undefined {
  if (!Array.isArray(value) || !value.length || value.length > MAX_ORIGINS) return undefined
  const allowedOrigins = value.map((origin: unknown) =>
    typeof origin === 'string' && origin.length <= 512 ? normalizeOrigin(origin) : undefined,
  )

  if (allowedOrigins.some((origin) => !origin)) return undefined
  const policy: BrowserPolicy = {
    allowedOrigins: [
      ...new Set(allowedOrigins.filter((origin): origin is string => Boolean(origin))),
    ],
    // The app's own pages (approval pages included) are never the agent's, whatever it asks.
    blockedOrigins: ownOrigins(),
    allowLocalNetwork: false,
  }

  return policy.allowedOrigins.every((origin) => allowedWebUrl(policy, origin)) ? policy : undefined
}
