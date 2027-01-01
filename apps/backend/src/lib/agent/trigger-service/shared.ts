// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { isHiddenSession } from '@/lib/identity/token-team-scope'
import { sanitizeScheduledGateForRead } from '@/mexerica/scheduled-gate'
import { eventOnlyMessageField } from '@/mexerica/trigger-event-values'
import { reserveView } from '@/mexerica/reserve-policy'
import { newsOnlyFields } from '@/mexerica/news-only/view'
import { redactPrecheckForHistory } from '@/mexerica/trigger-precheck-http'
import { parseTriggerTimeout } from '@/mexerica/trigger-timeout'

import { getConversationBySessionId } from '../db'
import { entityLink } from '../entity-link'
import { agentTriggers, isRetiredTriggerShape } from '../trigger-db'

import type { TriggerActorContext } from '../trigger-access'
import type {
  AgentTrigger,
  TriggerSource,
  TriggerSourceContext,
  TriggerType,
  WebhookAuthMode,
} from '../trigger-db'
import type { NotifyMode } from '@/mexerica/news-only/mode'

/** Who is performing a trigger mutation, and on whose behalf. */
export type TriggerCallerContext = {
  source: TriggerSource
  sourceContext?: TriggerSourceContext
} & TriggerActorContext

export type CreateTriggerInput = {
  name: string
  triggerType: TriggerType
  cronExpression?: string
  timeZone?: string
  /** Cron only: optional zero-token HTTP SHA-256 precheck (`{ kind: 'http', url }`). */
  precheck?: unknown
  /** Existing conversation every fire is delivered into. Every Trigger has one. */
  targetSessionId: string
  messageTemplate: string
  /** Auto-disable after this time (hourly expiry sweep). */
  expiresAt?: Date
  timeoutSeconds?: number
  stopPoints?: string[]
  itemJobs?: boolean
  requireQuote?: boolean
  notifyMode?: NotifyMode
  reserve?: Exclude<AgentTrigger['reserve'], undefined>
  /** Idempotency key: creating again with the same key returns the existing trigger. */
  dedupeKey?: string
  /** Ordinary trigger creation defaults to enabled. */
  enabled?: boolean
  packageConnections?: string[]
  packageChatId?: string
  /** Webhook flood guard: min seconds between runs (default from config; 0 disables). */
  minIntervalSeconds?: number
  payloadFilters?: unknown
  /** Webhook only: optional authentication pinning ('auto' by default). */
  webhookAuthMode?: WebhookAuthMode
  /** Webhook only (write-only): provider-issued signing secret for stripe/linear/sentry/standard-webhooks/hmac. */
  webhookSigningSecret?: string
  /** Composio only: `{ event, credentialId?, config? }`; an omitted `credentialId` picks the only connected account. */
  composio?: unknown
  /** Mexerica (MEP-1912): place only: `{ event: 'arrive' | 'leave' }`. */
  place?: unknown
  /** Mexerica (MEP-1207): cron only zero-token gate checked before scheduled fires. */
  scheduledGate?: unknown
}

export type UpdateTriggerPatch = {
  name?: string
  messageTemplate?: string
  enabled?: boolean
  cronExpression?: string
  timeZone?: string
  /** Cron only: a new HTTP precheck config, or null to remove it. */
  precheck?: unknown
  minIntervalSeconds?: number
  /** A new expiry, or null to remove it. */
  expiresAt?: Date | null
  timeoutSeconds?: number | null
  /** An empty list removes the points. */
  stopPoints?: string[]
  itemJobs?: boolean
  requireQuote?: boolean
  notifyMode?: NotifyMode
  reserve?: Exclude<AgentTrigger['reserve'], undefined>
  /** An empty list removes the rules. */
  payloadFilters?: unknown
  /** Webhook only: optional authentication pinning ('auto' by default). */
  webhookAuthMode?: WebhookAuthMode
  /** Webhook only (write-only): provider-issued signing secret, or null to clear it. */
  webhookSigningSecret?: string | null
  /** Composio only: the event's provider-side settings, replacing the current ones. */
  composioConfig?: unknown
  /** Mexerica (MEP-1912): place only: whether it waits for an arrival or a departure. */
  place?: unknown
  /** Mexerica (MEP-1207): cron only zero-token gate; null removes it. */
  scheduledGate?: unknown
}

/** A Trigger is created in a Task its creator owns, and that Task's owner owns it from then on. */
export async function assertBindableSession(
  sessionId: string,
  teamId: string | undefined,
  ownerUserId: string,
): Promise<void> {
  const target = await getConversationBySessionId(sessionId)

  if (
    !teamId ||
    !target ||
    isHiddenSession(target.sessionId) ||
    target.external ||
    target.archivedAt ||
    target.teamId !== teamId ||
    target.userId !== ownerUserId
  ) {
    throw new AppError(
      400,
      'invalid_target_session',
      'targetSessionId must be a Task you own in this team',
    )
  }
}

export async function assertTriggerTimeoutTarget(
  timeoutSeconds: number | null | undefined,
  targetSessionId?: string,
): Promise<void> {
  if (timeoutSeconds == null) return
  parseTriggerTimeout(timeoutSeconds)
  if (!targetSessionId || (await getConversationBySessionId(targetSessionId))?.kind === 'channel')
    throw new AppError(
      400,
      'invalid_request',
      'A time limit is only available for automations that start a turn',
    )
}

export function validateExpiresAt(expiresAt: Date): void {
  if (!(expiresAt instanceof Date) || Number.isNaN(expiresAt.getTime())) {
    throw new AppError(400, 'invalid_request', 'expiresAt must be a valid date')
  }
  if (expiresAt.getTime() <= Date.now()) {
    throw new AppError(400, 'invalid_request', 'expiresAt must be in the future')
  }
}

export function validateMinInterval(triggerType: TriggerType, seconds: number): void {
  if (triggerType === 'cron' || triggerType === 'place') {
    throw new AppError(
      400,
      'invalid_min_interval',
      'minIntervalSeconds is only valid for webhook and composio triggers',
    )
  }
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400) {
    throw new AppError(
      400,
      'invalid_min_interval',
      'minIntervalSeconds must be an integer between 0 and 86400',
    )
  }
}

export type SerializedTrigger = ReturnType<typeof serializeTrigger>

/**
 * Fields older rows still carry from the removed provider-wiring, cleanup and
 * Watch Group layers. Nothing reads them anymore; they are kept off the API so
 * no client acts on them.
 */
const RETIRED_TRIGGER_FIELDS = [
  'monitoringIdentity',
  'legacyMonitoringProvider',
  'legacyProviderChecked',
  'watchGroupId',
  'watchGroupPartitionKey',
  'watchGroupMemberKeys',
  'providerWiring',
  'providerWiringFinalizedAt',
  'cleanupStatus',
  'cleanupError',
  'cleanupErrorCode',
  'cleanupStartedAt',
  'cleanupUpdatedAt',
] as const

export type SerializeTriggerOptions = {
  exposeSecret?: boolean
  exposePrecheckUrl?: boolean
  /** Mexerica (MEP-1574): the owner's own view shows what a check by reads watches. */
  exposeReadsGate?: boolean
  readableNewsDestinations?: ReadonlyMap<string, string>
}

export function serializeTrigger(
  trigger: AgentTrigger,
  options: boolean | SerializeTriggerOptions = false,
) {
  const exposeSecret = typeof options === 'boolean' ? options : Boolean(options.exposeSecret)
  const exposePrecheckUrl =
    typeof options === 'boolean' ? options : Boolean(options.exposePrecheckUrl)
  const exposeReadsGate = typeof options === 'boolean' ? options : Boolean(options.exposeReadsGate)
  const destinations = typeof options === 'boolean' ? undefined : options.readableNewsDestinations
  const {
    _id,
    reserveWait: _reserveWait,
    reserveSlot: _reserveSlot,
    reserveOutcome: _reserveOutcome,
    reserve: _reserve,
    webhookSecret,
    webhookSigningSecret,
    completionEmail: _completionEmail,
    completionEmailEpoch: _completionEmailEpoch,
    dedupeKey: _dedupeKey,
    archiveEpoch: _archiveEpoch,
    runNowRequests: _runNowRequests,
    savingsTrial: _savingsTrial,
    routineConnection: _routineConnection,
    routineReconnect: _routineReconnect,
    executionCredentialAccess: _executionCredentialAccess,
    precheck: rawPrecheck,
    newsRuns: _storedNewsRuns,
    ...rest
  } = trigger

  for (const field of RETIRED_TRIGGER_FIELDS) delete (rest as Record<string, unknown>)[field]

  if (!exposeReadsGate && rest.runAnomalies)
    rest.runAnomalies = rest.runAnomalies.map(({ readsDrop: _private, ...entry }) => entry)

  // Composio's own ids route events and stay server-side; clients see what it watches.
  const composio = rest.composio && {
    event: rest.composio.event,
    credentialId: rest.composio.credentialId,
    config: rest.composio.config,
  }
  const precheck =
    rawPrecheck && (exposePrecheckUrl ? rawPrecheck : redactPrecheckForHistory(rawPrecheck))
  const precheckState = rest.precheckState && {
    ...(rest.precheckState.lastHash !== undefined ? { lastHash: rest.precheckState.lastHash } : {}),
    lastCheckedAt: rest.precheckState.lastCheckedAt,
    lastStatus: rest.precheckState.lastStatus,
    ...(rest.precheckState.lastError !== undefined
      ? { lastError: rest.precheckState.lastError }
      : {}),
  }

  return {
    id: _id?.toString(),
    ...(_id ? entityLink('trigger', _id.toString()) : {}),
    ...rest,
    timeoutSeconds: rest.timeoutSeconds ?? null,
    stopPoints: rest.stopPoints ?? [],
    itemJobs: rest.itemJobs ?? false,
    ...newsOnlyFields(trigger, exposeReadsGate, destinations),
    ...reserveView(trigger, exposeReadsGate),
    ...(rest.scheduledGate
      ? {
          scheduledGate: sanitizeScheduledGateForRead(rest.scheduledGate, {
            exposeReads: exposeReadsGate,
          }),
        }
      : {}),
    ...(composio ? { composio } : {}),
    ...(webhookSigningSecret ? { hasWebhookSigningSecret: true } : {}),
    ...(precheck ? { precheck } : {}),
    ...(precheckState ? { precheckState } : {}),
    // Mexerica: tells the apps the message carries no instruction of the owner's (MEP-1022).
    ...eventOnlyMessageField(rest.messageTemplate),
    ...(exposeSecret && webhookSecret ? { webhookSecret } : {}),
  }
}

/** Loads a trigger by id for management; retired database-alert rows read as missing. */
export async function findManagedTrigger(_id: ObjectId): Promise<AgentTrigger> {
  const trigger = await agentTriggers().findOne({ _id })

  if (!trigger || isRetiredTriggerShape(trigger)) {
    throw new AppError(404, 'not_found', 'Trigger not found')
  }

  return trigger
}

export function parseTriggerId(triggerId: string): ObjectId {
  if (!ObjectId.isValid(triggerId)) throw new AppError(400, 'invalid_id', 'Invalid triggerId')

  return new ObjectId(triggerId)
}

export function isDuplicateKeyError(err: unknown): boolean {
  return (err as { code?: number })?.code === 11000
}
