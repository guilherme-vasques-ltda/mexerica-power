// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../../i18n/index.ts'
import { kindName } from '../../act-alone/labels.ts'
import { AUTOPILOT_AUDIT_OUTCOMES } from '../autopilot-types.ts'
import { auditOutcomeLabel } from '../autopilot-notices.ts'
import { outcomeKindLabel } from '../labels.ts'

import type { HistoryEntry, HistoryKind, HistoryOutcome } from './history-types.ts'

export const HISTORY_PERIODS = ['today', '7', '30', '90'] as const
export type HistoryPeriod = (typeof HISTORY_PERIODS)[number]

export function periodLabel(period: HistoryPeriod): string {
  switch (period) {
    case 'today':
      return t('Today')
    case '7':
      return t('Last 7 days')
    case '30':
      return t('Last 30 days')
    case '90':
      return t('Last 90 days')
  }
}

/** The period's first moment: local midnight, so a whole day never shows in part. */
export function periodStart(period: HistoryPeriod, now = new Date()): string {
  const back = period === 'today' ? 0 : Number(period) - 1

  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).toISOString()
}

export function kindLabel(kind: HistoryKind): string {
  switch (kind) {
    case 'reply':
      return t('Replies to stalled tasks')
    case 'delegation':
      return t('Work handed to Bots')
    case 'plugin':
      return t('Outside services')
    case 'change':
      return t('Changes you can undo')
  }
}

/** What was done and where, in words. */
export function actionLabel(entry: HistoryEntry): string {
  if (entry.kind === 'reply') return t('Reply to a stalled task')
  if (entry.kind === 'delegation') return t('Work handed over')
  if (entry.kind === 'change') return entry.subject ? kindName(entry.subject) : ''
  const { service } = entry

  if (!service) return t('Step for the Bot itself')
  if (entry.action === 'followUp') return t('New instruction to {service}', { service })
  if (entry.action === 'stop') return t('Stop requested at {service}', { service })

  return t('Task sent to {service}', { service })
}

export function approvalLabel(approval: HistoryEntry['approval']): string {
  switch (approval) {
    case 'person':
      return t('Approved by you')
    case 'rule':
      return t('Automatic, as you allowed')
    case 'chat':
      return t('Started by Berga in the chat')
    case undefined:
      return ''
  }
}

export function outcomeLabel(outcome: HistoryOutcome): string {
  switch (outcome) {
    case 'done':
    case 'incomplete':
    case 'blocked':
    case 'handoff_needed':
      return outcomeKindLabel(outcome)
    case 'review':
      return t('Ready for review|berga')
    case 'unconfirmed':
      return t('Not confirmed|history')
    case 'running':
      return t('In progress')
    case 'waiting':
      return t('Waiting')
    case 'failed':
      return t('Failed')
    case 'refused':
      return t('Not carried out|history')
    case 'declined':
      return t('Declined by you')
    case 'stopped':
      return t('Stopped')
    case 'skipped':
      return t('Skipped')
    case 'undone':
      return t('Undone')
  }
}

/** Why a reply was not sent or confirmed, when the server says it in a code this app names. */
export function replyReason(entry: HistoryEntry): string {
  if (entry.outcome === 'done') return ''
  const known = AUTOPILOT_AUDIT_OUTCOMES.find((outcome) => outcome === entry.detail)

  return known ? auditOutcomeLabel(known) : ''
}
