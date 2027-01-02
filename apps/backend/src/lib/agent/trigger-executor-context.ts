// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withAskedBy } from '@/mexerica/own-request/mark'
import { isEventTemplateField } from '@/mexerica/trigger-event-values'

import { systemSender } from './message-metadata'
import { TRIGGER_SENDER_PREFIX } from './trigger-missed-runs'

import type { MessageMetadata } from './message-metadata'
import type { ConversationTriggerRun, ConversationTriggerRunKind } from './conversation-trigger-run'
import type { AgentTrigger } from './trigger-db'
import type { OutsideSpan } from '@/mexerica/outside-content'
import type { ReservedFire } from '@/mexerica/reserve-policy'

/** `spans`, when given, collects where each value that came from the event landed in the result. */
export function resolveMessageTemplate(
  template: string,
  payload: unknown,
  spans?: OutsideSpan[],
): string {
  if (!payload || typeof payload !== 'object') return template
  let shift = 0
  const resolved = (match: string, path: string): string => {
    const keys = path.trim().split('.')
    let value: unknown = payload

    for (const key of keys) {
      if (value == null || typeof value !== 'object') return match
      value = (value as Record<string, unknown>)[key]
    }
    if (value == null) return match
    if (typeof value === 'object') return JSON.stringify(value)
    if (typeof value === 'string') return value
    if (typeof value === 'symbol' || typeof value === 'function') return value.toString()
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
      return String(value)
    }

    return match
  }

  return template.replace(/\{\{(?=([^}]+))\1\}\}/g, (match, path: string, at: number) => {
    const value = resolved(match, path)

    if (spans && isEventTemplateField(path) && value !== match)
      spans.push([at + shift, at + shift + value.length])
    shift += value.length - match.length

    return value
  })
}

/** The provider's own words for the alert state, passed through unclassified. */
export function readReportedStatus(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined
  const root = payload as Record<string, unknown>
  const nested = [root.incident, root.data, (root.data as Record<string, unknown>)?.attributes]

  for (const source of [root, ...nested]) {
    if (!source || typeof source !== 'object') continue
    for (const field of ['status', 'state', 'severity', 'alertState']) {
      const value = (source as Record<string, unknown>)[field]

      if (typeof value === 'string' && value.trim()) return value.trim()
    }
  }

  return undefined
}

export type TriggerFireOptions = {
  /**
   * How this fire came about. Required — only the caller knows, and the run
   * list on the Trigger page exists to tell a scheduled fire apart from a
   * webhook and from someone pressing Run now. Defaulting it here would
   * mislabel runs silently.
   */
  runKind: ConversationTriggerRunKind
  deliveryId?: string
  deliveryIds?: string[]
  webhookSource?: string
  webhookEvent?: string
  /** Stable per fire (the BullMQ job id), so a redelivered fire is not delivered twice. */
  fireId?: string
  /** A scheduled fire's slot, from its scheduler, however late it arrives (MEP-781). */
  scheduledFor?: Date
  /** Mexerica (MEP-1790): the owner watches this run, so what it asks waits for them. The `permissionBasis` it runs. */
  rehearsal?: string
  /** Set exclusively by the worker for a BullMQ repeat job belonging to this schedule. */
  cronJob?: true
  reservedFire?: ReservedFire
  /** Owner accepted the single recovery option after reconnecting. */
  routineRecovery?: string
}

export type TriggerDelivery = Pick<
  TriggerFireOptions,
  'fireId' | 'scheduledFor' | 'rehearsal' | 'reservedFire' | 'routineRecovery'
> & {
  outside: OutsideSpan[]
  trigger: ConversationTriggerRun
  gateConsent?: string
  heldMessage?: true
}

/** The message a fire delivers, and where the event's values landed in it. */
export function renderTriggerMessage(
  trigger: AgentTrigger,
  webhookPayload: unknown,
  options: TriggerFireOptions,
): { text: string; outside: OutsideSpan[] } {
  const outside: OutsideSpan[] = []
  const context = templateContext(
    trigger,
    trigger._id!.toHexString(),
    webhookPayload,
    options,
    readReportedStatus(webhookPayload),
  )
  const text = resolveMessageTemplate(trigger.messageTemplate, context, outside)

  return { text, outside }
}

/**
 * Stable template context: `trigger.*` is always present; `payload.*` is the
 * webhook body (or undefined for cron). This way `{{payload.foo}}` resolves
 * for webhook triggers and templates don't have to special-case the source.
 */
function templateContext(
  trigger: AgentTrigger,
  triggerId: string,
  webhookPayload: unknown,
  options: TriggerFireOptions,
  reportedStatus: ReturnType<typeof readReportedStatus>,
) {
  const hasWebhookMeta = Boolean(
    options.webhookSource ??
    options.webhookEvent ??
    options.deliveryId ??
    options.deliveryIds?.length,
  )

  return {
    trigger: {
      id: triggerId,
      name: trigger.name,
      firedAt: new Date().toISOString(),
      ...(options.deliveryId ? { deliveryId: options.deliveryId } : {}),
      ...(options.deliveryIds?.length ? { deliveryIds: options.deliveryIds } : {}),
      ...(options.webhookSource ? { source: options.webhookSource } : {}),
      ...(options.webhookEvent ? { event: options.webhookEvent } : {}),
      ...(reportedStatus ? { reportedStatus } : {}),
    },
    ...(hasWebhookMeta
      ? {
          webhook: {
            ...(options.webhookSource ? { source: options.webhookSource } : {}),
            ...(options.webhookEvent ? { event: options.webhookEvent } : {}),
            ...(options.deliveryId ? { deliveryId: options.deliveryId } : {}),
            ...(options.deliveryIds?.length ? { deliveryIds: options.deliveryIds } : {}),
          },
        }
      : {}),
    ...(webhookPayload !== undefined ? { payload: webhookPayload } : {}),
  }
}

/**
 * A fire is the Trigger speaking, never the owner: shown and attributed as such. Mexerica: a delivery
 * from outside is not only its owner's request; the schedule and the owner's own run are.
 */
export function triggerMetadata(
  trigger: AgentTrigger,
  runKind?: ConversationTriggerRunKind,
): MessageMetadata {
  const triggerId = trigger._id!.toHexString()
  const metadata = withAskedBy(
    systemSender(
      `${TRIGGER_SENDER_PREFIX}${triggerId}`,
      trigger.name,
      `/teams/${trigger.teamId}/triggers/${triggerId}`,
    ),
    trigger.userId,
  )

  return runKind === 'webhook' || runKind === 'event'
    ? { ...metadata, askedByOthers: true }
    : metadata
}
