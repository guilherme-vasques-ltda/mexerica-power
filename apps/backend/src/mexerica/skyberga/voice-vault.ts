// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { consentVersionHeader } from '@/lib/identity/ai-consent'

import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.4.ts'

import { read } from './jev-request'
import { sameGrant } from './session-grant'
import { MAX_SDP_BYTES, VOICE_VAULT_MODEL, negotiateVoice, voiceSdp } from './voice-vault-openai'

import type { VaultLeaseStore } from './voice-vault-store'
import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.4.ts'

const OFFER_MS = 60_000
const PENDING_MS = 20_000
const MAX_DURATION_MS = 5 * 60_000
const LEASE_MS = 15_000

const id = z.string().regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/)
const offerSchema = z.strictObject({
  grant: z.custom<SkybergaGrant>(isSkybergaGrant),
  config: z.strictObject({
    provider: z.literal('openai_live'),
    credentialSource: z.literal('voice_connection'),
    voiceEnabled: z.literal(true),
    videoEnabled: z.literal(false),
    maxFps: z.literal(0),
    bargeInBudgetMs: z.number().positive().max(50).optional(),
  }),
  streamId: id,
})
const callSchema = offerSchema.extend({
  offerId: id,
  consent: z.literal(true),
  sdp: z.custom<string>(voiceSdp),
})

type OfferInput = z.infer<typeof offerSchema>
export type VoiceVaultActor = { userId: string; teamId: string; signInId: string }
export type VoiceVaultProof = OfferInput & { offerId: string }
export type VoiceVaultOperation = 'live-voice-vault-claim' | 'live-voice-vault-status'
type VaultKey = { revision: string; open: () => string }
type State = VoiceVaultProof &
  VoiceVaultActor & {
    revision: string
    expiresAt: number
  } & (
    | { phase: 'offer' }
    | { phase: 'pending' }
    | { phase: 'call'; callId: string; endsAt: number; countedAt: number }
  )

type Deps = {
  enabled: () => boolean
  policy: (actor: VoiceVaultActor, consentVersion?: string) => Promise<boolean>
  privateConversation: (actor: VoiceVaultActor, grant: OfferInput['grant']) => Promise<boolean>
  prove: (
    actor: VoiceVaultActor,
    op: VoiceVaultOperation,
    proof: VoiceVaultProof,
  ) => Promise<unknown>
  key: (userId: string) => Promise<VaultKey | null>
  invalidateKey: (userId: string, revision: string) => Promise<unknown>
  reserve: (userId: string, kind: 'offer' | 'start') => Promise<boolean>
  meter: (actor: VoiceVaultActor, requestId: string, seconds: number) => Promise<unknown>
  store: VaultLeaseStore
  negotiate?: typeof negotiateVoice
  now?: () => number
}

const headers = { 'cache-control': 'no-store' }
const reply = (value: object, status = 200) => Response.json(value, { status, headers })
const fail = (status: number, error: string) => reply({ error }, status)
const denied = () => fail(403, 'live_policy_denied')
const revoked = () => fail(403, 'live_consent_revoked')
const busy = () => fail(409, 'live_busy')
const missingKey = () => fail(409, 'openai_live_needs_key')
const limited = () => fail(429, 'live_rate_limited')
const inactive = () => reply({ active: false })
const done = () => new Response(null, { status: 204, headers })
const unavailable = () => fail(503, 'live_comm_error')

const sameActor = (a: VoiceVaultActor, b: VoiceVaultActor) =>
  a.userId === b.userId && a.teamId === b.teamId && a.signInId === b.signInId

const sameOffer = (a: VoiceVaultProof, b: VoiceVaultProof) =>
  a.offerId === b.offerId &&
  a.streamId === b.streamId &&
  a.config.bargeInBudgetMs === b.config.bargeInBudgetMs &&
  sameGrant(a.grant, b.grant)

const proofOf = ({ grant, config, offerId, streamId }: VoiceVaultProof): VoiceVaultProof => ({
  grant,
  config,
  offerId,
  streamId,
})

type Action = 'availability' | 'offer' | 'start' | 'renew' | 'revoke'

export function createVoiceVault(deps: Deps) {
  const now = deps.now ?? Date.now
  const negotiate = deps.negotiate ?? negotiateVoice
  const allowed = async (actor: VoiceVaultActor, request: Request) =>
    deps.enabled() &&
    (await deps.policy(
      actor,
      consentVersionHeader((header) => request.headers.get(header) ?? undefined),
    ))
  const privateOwner = async (actor: VoiceVaultActor, input: OfferInput) =>
    input.grant.userId === actor.userId && (await deps.privateConversation(actor, input.grant))
  const swap = (actor: VoiceVaultActor, expected?: string, next?: State) =>
    deps.store.swap(
      actor.userId,
      expected,
      next ? { raw: JSON.stringify(next), ttlMs: Math.max(1, next.expiresAt - now()) } : undefined,
    )
  const current = async (actor: VoiceVaultActor) => {
    const raw = await deps.store.read(actor.userId)
    const state = raw ? (JSON.parse(raw) as State) : undefined

    return { raw, state: state && now() < state.expiresAt ? state : undefined }
  }

  async function prove(state: State, operation: VoiceVaultOperation) {
    return (
      (await privateOwner(state, state)) &&
      (await deps.prove(state, operation, proofOf(state))) === true
    )
  }

  async function offer(actor: VoiceVaultActor, request: Request) {
    const input = offerSchema.safeParse(await read(request, 4096).catch(() => {}))

    if (!input.success) return fail(400, 'live_policy_denied')
    if (!(await deps.reserve(actor.userId, 'offer'))) return limited()
    if (!(await privateOwner(actor, input.data))) return denied()
    const key = await deps.key(actor.userId)

    if (!key) return missingKey()
    key.open()
    const { raw, state } = await current(actor)

    if (state && state.phase !== 'offer') return busy()
    const offerId = randomUUID()
    const next: State = {
      ...actor,
      ...input.data,
      phase: 'offer',
      offerId,
      revision: key.revision,
      expiresAt: now() + OFFER_MS,
    }

    if (request.signal.aborted || !(await swap(actor, raw, next))) return busy()

    return reply({
      offerId,
      provider: 'openai',
      model: VOICE_VAULT_MODEL,
      payer: 'personal_openai_api',
      expiresAt: next.expiresAt,
      maxDurationMs: MAX_DURATION_MS,
    })
  }

  async function start(actor: VoiceVaultActor, request: Request) {
    const input = callSchema.safeParse(await read(request, 2 * MAX_SDP_BYTES).catch(() => {}))

    if (!input.success) return fail(400, 'live_policy_denied')
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)])
    const { raw, state } = await current(actor)

    if (
      state?.phase !== 'offer' ||
      !raw ||
      !sameActor(actor, state) ||
      !sameOffer(state, input.data)
    )
      return revoked()
    const pending: State = { ...state, phase: 'pending', expiresAt: now() + PENDING_MS }
    const pendingRaw = JSON.stringify(pending)

    if (!(await swap(actor, raw, pending))) return revoked()

    let activated = false

    try {
      if (!(await prove(pending, 'live-voice-vault-claim'))) return revoked()
      if (!(await deps.reserve(actor.userId, 'start'))) return limited()
      if (signal.aborted || !(await allowed(actor, request))) return revoked()
      const key = await deps.key(actor.userId)

      if (!key || key.revision !== state.revision) return revoked()
      signal.throwIfAborted()
      const endsAt = now() + MAX_DURATION_MS
      const answer = await negotiate(key.open(), input.data.sdp, signal)

      if (answer === 'invalid_key') {
        await deps.invalidateKey(actor.userId, state.revision)

        return missingKey()
      }
      if (!answer) return fail(502, 'openai_live_disconnected')
      if (
        !(await prove(pending, 'live-voice-vault-status')) ||
        !(await allowed(actor, request)) ||
        (await deps.key(actor.userId))?.revision !== state.revision ||
        signal.aborted
      )
        return revoked()
      const next: State = {
        ...pending,
        phase: 'call',
        callId: randomUUID(),
        countedAt: now(),
        endsAt,
        expiresAt: Math.min(now() + LEASE_MS, endsAt),
      }

      activated = await swap(actor, pendingRaw, next)
      if (!activated) return revoked()

      return reply({ callId: next.callId, sdp: answer.sdp, expiresAt: next.expiresAt })
    } finally {
      if (!activated) await swap(actor, pendingRaw).catch(() => {})
    }
  }

  async function checkpoint(state: Extract<State, { phase: 'call' }>, next?: typeof state) {
    const until = Math.min(now(), state.expiresAt)
    const seconds = Math.max(0, Math.floor((until - state.countedAt) / 1000))
    const countedAt = state.countedAt + 1000 * seconds

    if (!(await swap(state, JSON.stringify(state), next && { ...next, countedAt }))) return false
    if (seconds) await deps.meter(state, `${state.callId}:${countedAt}`, seconds)

    return true
  }

  async function renew(actor: VoiceVaultActor, callId: string, request: Request) {
    const { state } = await current(actor)

    if (state?.phase !== 'call' || state.callId !== callId || !sameActor(actor, state))
      return inactive()
    if (
      !(await prove(state, 'live-voice-vault-status')) ||
      !(await allowed(actor, request)) ||
      (await deps.key(actor.userId))?.revision !== state.revision ||
      now() >= state.expiresAt
    ) {
      await checkpoint(state)

      return inactive()
    }
    const expiresAt = Math.min(now() + LEASE_MS, state.endsAt)

    return (await checkpoint(state, { ...state, expiresAt }))
      ? reply({ active: true, expiresAt })
      : inactive()
  }

  async function revoke(actor: VoiceVaultActor, callId: string) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const { state } = await current(actor)

      if (state?.phase !== 'call' || state.callId !== callId || !sameActor(actor, state))
        return done()
      if (await checkpoint(state)) return done()
    }

    return unavailable()
  }

  return async (actor: VoiceVaultActor, action: Action, request: Request, callId?: string) => {
    try {
      if (action === 'revoke' || action === 'renew') {
        if (!id.safeParse(callId).success || !callId) return fail(400, 'live_policy_denied')
        if (action === 'revoke') return await revoke(actor, callId)
        if (!(await allowed(actor, request))) {
          await revoke(actor, callId)

          return inactive()
        }

        return await renew(actor, callId, request)
      }
      if (!deps.enabled()) return fail(404, 'live_policy_denied')
      if (!(await allowed(actor, request))) return denied()
      if (action === 'availability') {
        const key = await deps.key(actor.userId)

        key?.open()
        if (key) await deps.store.read(actor.userId)

        return reply({ available: key !== null })
      }
      if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
        return fail(400, 'live_policy_denied')

      return action === 'offer' ? await offer(actor, request) : await start(actor, request)
    } catch {
      return unavailable()
    }
  }
}
