import { createHash, randomBytes } from 'node:crypto'

import { verifyAuthenticationResponse } from '@simplewebauthn/server'
import { z } from 'zod'

import { readUniqueMcpMessages } from '../../../src/mexerica/connection-policy-mcp'
import { grantSchema } from '../../../src/mexerica/mcp-assist/contract'
import { resolveRead } from '../../../src/mexerica/mcp-assist/read-profile'

import type { Grant } from '../../../src/mexerica/mcp-assist/contract'
import type { ReadProfile } from '../../../src/mexerica/mcp-assist/read-profile'
import type { AuthenticationResponseJSON, WebAuthnCredential } from '@simplewebauthn/server'

const LIMIT = 20
const DURATION = 15 * 60_000
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value))
const call = z.strictObject({
  jsonrpc: z.literal('2.0'),
  method: z.literal('tools/call'),
  id: z.union([z.number().int().safe(), z.string().min(1).max(128)]),
  params: z.strictObject({ name: z.string(), arguments: z.record(z.unknown()) }),
})
type Context = {
  grant: Grant
  source: string
  appSession: string
  installation: string
  replica: string
  executionId: string
  keyFingerprint: string
}

export function consentTrial(args: {
  current: () => Context
  now: () => number
  signal: AbortSignal
  credential: WebAuthnCredential
  profile: ReadProfile
  origin: string
  rpID: string
}) {
  const { signal, now, origin, rpID } = args
  const credential = structuredClone(args.credential)
  const started = now()
  const expiresAt = started + DURATION
  const bound = structuredClone(args.current())
  const grant = grantSchema.parse(bound.grant)
  const scope = JSON.stringify(bound)
  const profile = args.profile
  const challenge = digest([
    'mcp-session-v1',
    origin,
    rpID,
    credential.id,
    scope,
    profile.name,
    started,
    expiresAt,
    LIMIT,
    randomBytes(32).toString('base64url'),
  ]).digest('base64url')
  const used = new Set<number | string>()
  let spent = false
  let enabled = false
  let closed = false

  function close() {
    closed = true
    enabled = false
    used.clear()
    signal.removeEventListener('abort', close)
  }
  signal.addEventListener('abort', close, { once: true })

  function live() {
    if (
      closed ||
      signal.aborted ||
      now() < started ||
      now() >= expiresAt ||
      bound.source !== 'app' ||
      bound.grant.botId !== bound.grant.sessionId ||
      JSON.stringify(args.current()) !== scope ||
      new Set(grant.scopes).size !== grant.scopes.length ||
      !resolveRead(grant, profile.name, [profile])
    ) {
      close()
      return false
    }
    return true
  }

  async function open(response: AuthenticationResponseJSON) {
    if (spent) return false
    spent = true
    if (
      !live() ||
      response.id !== credential.id ||
      response.authenticatorAttachment !== 'platform' ||
      now() - started >= 60_000
    )
      return false
    const checked = await verifyAuthenticationResponse({
      response,
      credential,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    }).catch(() => null)
    const info = checked?.authenticationInfo

    enabled = Boolean(
      checked?.verified &&
      info?.userVerified &&
      info.credentialDeviceType === 'singleDevice' &&
      !info.credentialBackedUp &&
      info.credentialID === credential.id &&
      live() &&
      now() - started < 60_000,
    )
    return enabled
  }

  function consume(body: string, actionHash: string) {
    if (!enabled || !live() || Buffer.byteLength(body) > 256 * 1024) return false
    const parsed = readUniqueMcpMessages(Buffer.from(body))
    if (!parsed || parsed.batch || parsed.messages.length !== 1) return false
    const message = call.safeParse(parsed.messages[0])
    if (!message.success) return false
    const { id, params } = message.data
    if (used.has(id) || params.name !== profile.name) return false
    try {
      const canonical = JSON.stringify({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: profile.name, arguments: profile.arguments(params.arguments) },
      })
      const local = digest([
        'mcp-read-v1',
        grant.id,
        grant.profile,
        grant.revision,
        grant.fingerprint,
        grant.userId,
        grant.teamId,
        grant.deviceId,
        grant.botId,
        grant.sessionId,
        grant.requestId,
        grant.resource,
        grant.issuer,
        grant.scopes,
        bound.executionId,
        canonical,
      ]).digest('hex')

      if (body !== canonical || local !== actionHash || !live()) return false
      used.add(id)
      if (used.size === LIMIT) close()
      return true
    } catch {
      return false
    }
  }

  return { challenge, open, consume, close }
}
