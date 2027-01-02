// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The connection rule that sends a Bot's plans without the card (MEP-1421).
import { t } from '../../i18n/index.ts'

import type {
  AutoRule,
  Destination,
  Grant,
  HeldBy,
  PluginOp,
  Snapshot,
  SpendUnit,
  Step,
} from './contract.ts'

const units: readonly string[] = ['acu', 'credits'] satisfies SpendUnit[]

/** The unit a connection's spend is held to, only when the server sends by rule and this app knows it. */
export function autoUnit(
  view: Pick<Snapshot, 'features' | 'spendUnits'> | undefined,
  d: Destination,
) {
  const existing = Object.keys(d.auto ?? {}).length > 0
  const unit =
    existing || view?.features?.includes('autoDispatch')
      ? view?.spendUnits?.[d.target.provider]
      : undefined

  return unit && units.includes(unit) ? (unit as SpendUnit) : undefined
}

export const STEPS = { min: 1, max: 6 }
export const PER_DAY = { min: 1, max: 50 }
const within = (n: number, range: { min: number; max: number }) =>
  Number.isInteger(n) && n >= range.min && n <= range.max

/** Devin holds each task to the connection's ACU limit; the others need a cap of their own. */
export function ruleReady(unit: SpendUnit, rule: AutoRule, acuLimit?: number) {
  if (!within(rule.maxSteps, STEPS) || !within(rule.maxPerDay, PER_DAY)) return false
  if (unit === 'acu') return acuLimit !== undefined

  return rule.spendLimit !== undefined && rule.spendLimit > 0 && rule.spendLimit <= 100_000
}

export const newRule = (): AutoRule => ({ maxSteps: 3, maxPerDay: 10 })

/** The rule changes to send after the access was saved; a Bot that lost "send" loses its rule there. */
export function ruleChanges(
  id: string,
  before: Record<string, AutoRule>,
  after: Record<string, AutoRule>,
  grants: Record<string, Grant>,
): PluginOp[] {
  const bots = new Set([...Object.keys(before), ...Object.keys(after)])

  return [...bots].flatMap((botId): PluginOp[] => {
    const rule = after[botId]

    if (JSON.stringify(rule) === JSON.stringify(before[botId])) return []
    if (rule && grants[botId] !== 'approve') return []
    if (!rule && grants[botId] !== 'approve') return []

    return [{ kind: 'autoDispatch', id, botId, rule: rule ?? null }]
  })
}

/** Why a connection with the rule still asked, in words; nothing for a plan no rule covers. */
export function heldText(reason: HeldBy | undefined) {
  switch (reason) {
    case 'unattended':
      return t('Waiting for you: this did not come from you in the chat.')
    case 'untrusted':
      return t('Waiting for you: this turn read text from outside, so it asks first.')
    case 'destructive':
      return t('Waiting for you: stopping a task always asks.')
    case 'refused':
      return t('Waiting for you: the service refused the key last time.')
    case 'spend':
      return t('Waiting for you: the spending of this service cannot be capped.')
    case 'steps':
      return t('Waiting for you: the plan has more steps than your rule allows.')
    case 'daily':
      return t('Waiting for you: this connection reached its send limit for the last 24 hours.')
    case 'unrecorded':
      return t(
        'Waiting for you: this chat cannot yet confirm every tool it used, so it asks first.',
      )
    case 'no_rule':
    case undefined:
      return undefined
  }
}

/** A step the rule interrupted reads in the app's language, not as the server wrote it. */
export function stepErrorText(step: Partial<Step>) {
  if (step.errorCode === 'spend_limit')
    return t('Stopped by your rule: the task passed its spending cap.')
  if (step.errorCode === 'spend_unread')
    return t('Stopped by your rule: the task’s spending could not be confirmed.')
  if (step.ask)
    return t(
      'Mexerica could not confirm whether this work started. Check in the service before you ask for it again.',
    )
  if (step.status === 'unknown')
    return t('The service has not confirmed this work yet. It is never sent again on its own.')

  return step.error
}
