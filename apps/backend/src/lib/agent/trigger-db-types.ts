// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentCredentialAccess } from './db'
import type { ComposioTriggerConfig, ComposioTriggerEvent } from '@/lib/composio-triggers'
import type { NewsRun, NotifyMode } from '@/mexerica/news-only/mode'
import type { RoutineEmailConsent } from '@/mexerica/routine-notices/preference'
import type { PlaceStart } from '@/mexerica/place-automations/place'
import type { LastWebhookDelivery } from '@/mexerica/webhook-delivery-status'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { WebhookAuthMode } from '@/mexerica/webhook-inbound/types'
import type { TriggerPrecheck, TriggerPrecheckState } from '@/mexerica/trigger-precheck'
import type { TriggerCredentialMode } from './trigger-credential-access'
import type { PayloadFilter } from './trigger-payload-filter'
import type { ScheduledGate } from '@/mexerica/scheduled-gate'
import type { SavingsTrial } from '@/mexerica/scheduled-gate/trial/model'
import type { RoutineConnection, RoutineReconnect } from '@/mexerica/routine-reconnect/state'
import type { ObjectId } from 'mongodb'

export const TRIGGER_TYPES = ['cron', 'webhook', 'composio', 'place'] as const

export type TriggerType = (typeof TRIGGER_TYPES)[number]

/**
 * A Trigger woken by a Composio event on its owner's own Gmail or Google
 * Calendar. Routed by `triggerInstanceId`, and only while the event's
 * connected account is still `connectedAccountId`, the account of the owner's
 * Personal Credential `credentialId`.
 */
export type ComposioTriggerBinding = {
  event: ComposioTriggerEvent
  credentialId: string
  connectedAccountId: string
  config: ComposioTriggerConfig
  /** Composio's id for the instance; absent until it is first created. */
  triggerInstanceId?: string
}

/**
 * Who created the trigger. 'user' = the desktop/web UI (and legacy rows with
 * no value), 'agent' = the removed agent trigger tools. 'agent' and
 * 'automation' have no current writer; they stay readable for stored rows.
 */
export type TriggerSource = 'user' | 'agent' | 'automation'
export type TriggerExecutionAuthorizationStatus = 'unchecked' | 'valid' | 'invalid'

export type TriggerSourceContext = {
  /** Agent conversation that created the trigger (jump back to the journal). */
  sessionId?: string
}

/** Why a run went wrong: it never started, or a restart cut it off after it ran a tool. */
export type TriggerRunAnomalyReason =
  | 'did-not-run'
  | 'cut-off-after-tools'
  | 'timed-out'
  | 'late-window-expired'
  | 'account-disconnected'

/**
 * Mexerica (MEP-781): one run of a cron Trigger that went wrong, kept after the next good run.
 * `id` is stable per occurrence: `scheduled:<due time>` for a scheduled time, so the sweep and a
 * redelivered fire share it, and `manual:fire:<message>` for a Run now, which never takes a
 * scheduled slot.
 */
export type TriggerRunAnomaly = {
  id: string
  kind: 'scheduled' | 'manual'
  /** When it was due; for a Run now, when it was fired. */
  at: Date
  /** When the fire reached the worker, if it did. */
  firedAt?: Date
  /** Absent only on entries whose cause was not known when recorded. */
  reason?: TriggerRunAnomalyReason
  /** A reads fire deliberately discarded before a turn. Never a retry or outage. */
  readsDrop?: 'check_not_standing' | 'target_busy'
}

export type AgentTrigger = {
  _id?: ObjectId
  /**
   * Owner of the Task the Trigger belongs to, copied when it is created there.
   * The Trigger runs as this user and only this user may change it.
   */
  userId: string
  teamId?: string
  /**
   * `all` resolves the principal's credentials at run time; `selected` pins
   * the scope in `executionCredentialAccess`. Absent on rows written before
   * the field existed, which read as `all`.
   */
  credentialMode?: TriggerCredentialMode
  /**
   * The connector scope the user picked. Only meaningful under
   * `credentialMode: 'selected'`, where runtime access is this scope
   * intersected with the principal's current access.
   */
  executionCredentialAccess?: AgentCredentialAccess
  packageConnections?: string[]
  /** Mexerica: the private chat that opened with the Agent whose package brought this routine. */
  packageChatId?: string
  executionAuthorizationStatus?: TriggerExecutionAuthorizationStatus
  executionAuthorizationCheckedAt?: Date
  executionAuthorizationError?: string
  name: string
  triggerType: TriggerType
  cronExpression?: string
  timeZone?: string
  /** When the current cron schedule took effect. Older rows may have only updatedAt. */
  scheduleEffectiveAt?: Date
  /** Mexerica (MEP-902): optional zero-token HTTP SHA-256 precheck for cron Triggers. */
  precheck?: TriggerPrecheck
  /** Mexerica (MEP-902): incremented only when `precheck` changes, independent of unrelated edits. */
  precheckRevision?: number
  /** Mexerica (MEP-902): latest result of the HTTP precheck. */
  precheckState?: TriggerPrecheckState
  webhookSecret?: string
  webhookSigningSecret?: EncryptedSecret | string
  webhookAuthMode?: WebhookAuthMode
  composio?: ComposioTriggerBinding
  /** Mexerica (MEP-1912): `place` only. Arriving or leaving; where is known only to the iPhone. */
  place?: PlaceStart
  /**
   * The existing conversation every fire is delivered into. It must belong to
   * the execution principal in the same team. Required on every new Trigger;
   * absent only on legacy rows created before that.
   */
  targetSessionId?: string
  messageTemplate: string
  enabled: boolean
  source?: TriggerSource
  sourceContext?: TriggerSourceContext
  /** Auto-disable after this time (hourly expiry sweep). */
  expiresAt?: Date
  timeoutSeconds?: number
  /** Mexerica (MEP-1782): where its owner asked the Bot to stop and ask first. */
  stopPoints?: string[]
  /** Mexerica (MEP-1783): each run opens one job per item and skips what it already handled. */
  itemJobs?: boolean
  requireQuote?: boolean
  /** Mexerica (MEP-1768): `news` tells the owner only when a run found something; absent is `always`. */
  reserve?: import('@/mexerica/reserve-policy').Reserve | null
  reserveWait?: import('@/mexerica/reserve-policy').Waiting
  reserveSlot?: Date
  reserveOutcome?: import('@/mexerica/reserve-policy').ReserveOutcome
  notifyMode?: NotifyMode
  /** The owner opted in to generic completion notices for this private routine. */
  completionEmail?: RoutineEmailConsent
  /** Revoking consent also invalidates any code that was already issued. */
  completionEmailEpoch?: string
  /** Mexerica (MEP-1768): how the latest runs in `news` mode ended, oldest first. */
  newsRuns?: NewsRun[]
  /** Owner-only evidence for a task completion check, separate from the active gate. */
  savingsTrial?: SavingsTrial
  /** Idempotency key for automation callers: create with the same key returns the existing trigger. */
  dedupeKey?: string
  /**
   * Minimum seconds between webhook-triggered runs. A delivery sooner is held
   * (heldDeliveries) and fires with the others when the window ends. Unset or 0: no limit.
   * Cron runs are already rate-bound by their schedule and manual test-fires
   * are user-initiated, so only webhook deliveries consult this.
   */
  minIntervalSeconds?: number
  /** Webhook and Composio only: a delivery that fails these rules is answered and starts no turn. */
  payloadFilters?: PayloadFilter[]
  /** Mexerica (MEP-1207): cron only zero-token gate checked before scheduled fires. */
  scheduledGate?: ScheduledGate
  /**
   * Optimistic fence for execution-affecting edits. Legacy rows without this
   * field are revision 0; new triggers start at revision 1.
   */
  configRevision?: number
  /** Mexerica (MEP-1660): revisions of the instructions and schedule that a read grant covers. */
  personalReadRevision?: string
  /** Mexerica (MEP-1660): this schedule runs in the private reader, even after access is withdrawn. */
  personalReads?: true
  personalReadMaxDelayMinutes?: import('@/mexerica/automation-permissions/personal-delay').PersonalDelayMinutes
  lastRunAt?: Date
  /** Task archive epoch in which this Trigger was created. */
  archiveEpoch?: number
  /** Webhook deliveries that arrived inside the minimum-interval window, oldest first. */
  heldDeliveries?: unknown[]
  /** Mexerica (MEP-1716): accepted from their sender, and not in the conversation yet. */
  keptDeliveries?: import('@/mexerica/kept-deliveries/entry').KeptDelivery[]
  /** Mexerica (MEP-906): compact diagnostics of the latest webhook delivery. */
  lastWebhookDelivery?: LastWebhookDelivery
  /** When a scheduled fire last reached the worker, whatever the turn's outcome. */
  lastFiredAt?: Date
  /** Time of the latest fire that never ran; unset by the next turn that runs. */
  missedRunAt?: Date
  /** Mexerica (MEP-1780): prior scheduled account and the one sign-in delay per revision. */
  routineConnection?: RoutineConnection
  routineReconnect?: RoutineReconnect
  /**
   * Mexerica (MEP-781): the latest runs that went wrong, oldest first, at most
   * MAX_RUN_ANOMALIES. Not cleared by a run, so the Agenda keeps each one and why.
   */
  runAnomalies?: TriggerRunAnomaly[]
  /**
   * Fires in a row whose turn failed for a reason that cannot pass with time.
   * Unset by a turn that runs and by the pause it leads to.
   */
  failedRunCount?: number
  /** Mexerica (MEP-713): `draft` when a Bot created it; absent or `armed` is read only for Bots. */
  lifecycle?: 'draft' | 'armed'
  /** Mexerica (MEP-713): failed fires in a row, any cause; the fifth pauses the Trigger. */
  consecutiveFailures?: number
  /** When the current run of failures began; a run that ran after it ends the streak. */
  failingSince?: Date
  autoPausedAt?: Date
  autoPauseReason?: string
  /** Mexerica (MEP-1780): the latest "Run now" presses that ran (mexerica/trigger-run-now.ts). */
  runNowRequests?: string[]
  /** Mexerica (MEP-1627): the latest fire whose turn ran to its end (mexerica/trigger-good-run.ts). */
  lastGoodRun?: { startedAt: Date; endedAt: Date }
  /** Mexerica (MEP-1627): which approved repair last changed it, written with that change. */
  lastRepair?: { attempt: string; at: Date }
  createdAt: Date
  updatedAt: Date
}
