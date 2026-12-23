// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  decisionErrorFor,
  decisionRisk,
  isAction,
  isDecisionConfig,
  isDecisionResult,
  isSkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  JevKeySource,
  Action,
  DecisionConfig,
  Risk,
  SkybergaErrorCode,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'

import { fromProvider, minConfidence, questions } from './decision-providers.ts'
import { exportAxLabel, isExportableRole } from './decision-redaction.ts'
import {
  endpoint,
  invalidGeminiApiKey,
  isDirectSource,
  jevKeyAccount,
  providerBody,
  sendDecision,
} from './decision-http.ts'
import type { createStageTelemetry } from './stage-telemetry.ts'
export { createStageTelemetry } from './stage-telemetry.ts'
export {
  redactAxLabel,
  exportAxLabel,
  exportAxNode,
  isExportableRole,
  choiceDoubt,
  standsIn,
} from './decision-redaction.ts'
export {
  jevKeyAccount,
  OPENROUTER_KEY_ACCOUNT,
  TYPESAFE_KEY_ACCOUNT,
  testTypeSafeConnection,
} from './decision-providers.ts'

const MAX_BYTES = 32 * 1024

export type DecisionFailure =
  | 'offline'
  | 'invalid_key'
  | 'missing_key'
  | 'budget_exhausted'
  | 'consent_required'
  | SkybergaErrorCode
export type DecisionCandidate = {
  id: string
  role: string
  label: string
  description: string
  title: string
}
export type DecisionQuery = {
  grant: SkybergaGrant
  requestId: string
  action: Action
  floor: Risk
  role: string
  label: string
  candidates: DecisionCandidate[]
}
export type DecisionAnswer =
  { ok: true; candidateId: string | null; risk: Risk } | { ok: false; reason: DecisionFailure }
type Options = {
  settings: () => DecisionConfig
  current: (grant: SkybergaGrant) => boolean
  /** Authenticated POST to this team's Skyberga endpoint. */
  cloud: (body: string, signal: AbortSignal) => Promise<Response>
  /** Provider-service Keychain account, read solely in main. */
  keychain: { get: (account: string) => Promise<string | null> }
  readKey?: (source: JevKeySource, current: () => boolean) => Promise<string | null>
  geminiBase?: () => string | undefined
  timeoutMs?: number
  fetch?: typeof fetch
  consentRevision?: () => number
  telemetry?: ReturnType<typeof createStageTelemetry>
}

function clean(query: DecisionQuery): DecisionQuery | null {
  if (
    !isSkybergaGrant(query.grant) ||
    !isAction(query.action) ||
    !/^[a-zA-Z0-9._:-]{1,128}$/.test(query.requestId) ||
    !isExportableRole(query.role) ||
    (query.floor !== 'allow' && query.floor !== 'approval')
  )
    return null
  const candidates = query.candidates
    .filter((candidate) => isExportableRole(candidate.role))
    .slice(0, 15)
    .map(({ id, role, label, description, title }) => ({
      id,
      role,
      label: exportAxLabel(label),
      description: exportAxLabel(description),
      title: exportAxLabel(title),
    }))

  if (
    candidates.length < 2 ||
    new Set(candidates.map((c) => c.id)).size !== candidates.length ||
    !candidates.every((c) => /^c(?:[1-9]|1[0-5])$/.test(c.id))
  )
    return null
  const { grant, requestId, action, floor, role, label } = query

  return {
    grant: structuredClone(grant),
    requestId,
    action,
    floor,
    role,
    label: exportAxLabel(label),
    candidates,
  }
}

const fail = (reason: DecisionFailure): DecisionAnswer => ({ ok: false, reason })

export function createDecisionClient(options: Options) {
  return async (query: DecisionQuery, signal: AbortSignal): Promise<DecisionAnswer> => {
    const start = performance.now()
    const settings = options.settings()
    const revision = options.consentRevision?.()

    if (!isDecisionConfig(settings) || !settings.consent) return fail('consent_required')
    const source = settings.source
    const openrouterModel = settings.source === 'openrouter' ? settings.model : undefined
    const direct = isDirectSource(source)
    const providerFailure = (reason: 'missing_key' | 'invalid_key' | 'offline' | 'failed') =>
      fail(direct ? decisionErrorFor(source, reason) : reason === 'failed' ? 'offline' : reason)

    if (signal.aborted || !options.current(query.grant)) return providerFailure('offline')
    if (settings.availability !== 'available')
      return settings.availability === 'budget_exhausted'
        ? fail('budget_exhausted')
        : providerFailure(settings.availability)
    const safe = clean(query)

    if (!safe) return { ok: true, candidateId: null, risk: 'deny' }
    const pending = {
      sessionId: safe.grant.sessionId,
      generation: safe.grant.generation,
      requestId: safe.requestId,
      minConfidence,
    }
    const current = () => {
      const currentSettings = options.settings()

      return (
        options.consentRevision?.() === revision &&
        !signal.aborted &&
        options.current(safe.grant) &&
        currentSettings.consent &&
        currentSettings.source === settings.source &&
        currentSettings.model === settings.model &&
        currentSettings.availability === 'available'
      )
    }
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(options.timeoutMs ?? 1800)])

    try {
      let response: Response

      if (source === 'cloud') {
        const body = JSON.stringify({ ...safe, consent: true })

        if (Buffer.byteLength(body) > MAX_BYTES) return fail('cloud_unavailable')
        response = await options.cloud(body, deadline)
      } else {
        const url = endpoint(source, source === 'gemini' ? options.geminiBase?.() : undefined)

        if (!url) return providerFailure('offline')
        const key = options.readKey
          ? await options.readKey(source, () => current() && !deadline.aborted)
          : await options.keychain.get(jevKeyAccount(source))

        if (!current() || deadline.aborted) return providerFailure('offline')
        if (!key) return providerFailure('missing_key')
        const body = providerBody(
          source,
          {
            action: safe.action,
            role: safe.role,
            label: safe.label,
            candidates: safe.candidates,
          },
          questions(safe),
          openrouterModel,
        )

        if (Buffer.byteLength(body) > MAX_BYTES) return providerFailure('failed')
        response = await sendDecision(options.fetch ?? fetch, url, source, key, body, deadline)
      }
      if (!current() || deadline.aborted) return providerFailure('offline')
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          if (source !== 'cloud') return providerFailure('invalid_key')
          const error = await response.json().catch(() => undefined)

          if ((error as { reason?: unknown } | undefined)?.reason === 'consent_required')
            return fail('consent_required')
        }
        if (response.status === 429 && settings.source === 'cloud') return fail('budget_exhausted')

        if (source === 'gemini' && response.status === 400) {
          const invalid = await invalidGeminiApiKey(source, response)

          if (!current() || deadline.aborted) return providerFailure('offline')
          if (invalid) return providerFailure('invalid_key')
        }

        return source === 'cloud'
          ? fail('cloud_unavailable')
          : providerFailure(
              response.status >= 500 || response.status === 429 ? 'offline' : 'failed',
            )
      }
      const value: unknown = await response.json().catch(() => null)

      if (!current() || deadline.aborted) return providerFailure('offline')
      const result = source === 'cloud' ? value : fromProvider(safe, source, value, openrouterModel)

      if (
        !isDecisionResult(result) ||
        result.source !== settings.source ||
        result.sessionId !== pending.sessionId ||
        result.generation !== pending.generation ||
        result.requestId !== pending.requestId
      )
        return source === 'cloud' ? fail('cloud_unavailable') : providerFailure('failed')
      if (result.status === 'error') {
        return fail(
          result.code === 'consent_required' || result.code === 'budget_exhausted'
            ? result.code
            : settings.source === 'cloud'
              ? 'cloud_unavailable'
              : 'offline',
        )
      }
      const risk = decisionRisk(safe.floor, settings, pending, result)
      const candidateId = risk !== 'deny' && result.status === 'decided' ? result.candidateId : null

      return candidateId && safe.candidates.some((c) => c.id === candidateId)
        ? { ok: true, candidateId, risk }
        : { ok: true, candidateId: null, risk: 'deny' }
    } catch {
      return source === 'cloud' && !deadline.aborted
        ? fail('cloud_unavailable')
        : providerFailure('offline')
    } finally {
      options.telemetry?.record('jevMs', performance.now() - start)
    }
  }
}
