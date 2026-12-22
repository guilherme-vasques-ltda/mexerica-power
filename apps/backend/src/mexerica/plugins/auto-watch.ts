// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The worker's spend watch over tasks the connection rule sent (MEP-1421). Interrupting is
// automatic; ending a task for good still asks the person.
import { spendUnit } from './auto-policy'

import type { Adapter, Target } from './adapter'
import type { RecordPlan, Step } from './contract'

const errors = {
  spend_limit: 'Interrompida pela regra da conexão: a tarefa passou do teto de gasto.',
  spend_unread: 'Interrompida pela regra da conexão: o gasto da tarefa não pôde ser confirmado.',
} as const

/** Reads in a row without a spend figure before the task is interrupted. */
export const MAX_MISSES = 3
/** A step the rule sent with a spending cap, once it left. */
export const watched = (plan: RecordPlan, index: number, step: Step) =>
  Boolean(plan.sentByRule) && plan.caps?.[index] != null && step.status !== 'sending'
/** Uncertain work may be spending too: the cap does not wait for it to be confirmed. */
const live = (step: Step) => ['running', 'waiting', 'unknown'].includes(step.status)

export const spendInterrupted = (step: Step): step is Step & { errorCode: keyof typeof errors } =>
  step.errorCode === 'spend_limit' || step.errorCode === 'spend_unread'

/** Runs on every pass, also when the status could not be read: the cap never waits on it. */
export async function watchSpend(
  adapter: Adapter,
  target: Target,
  token: string,
  plan: RecordPlan,
  index: number,
  before: Step,
  step: Step,
): Promise<Step> {
  const kept = spendInterrupted(before)
    ? { ...step, errorCode: before.errorCode, error: errors[before.errorCode] }
    : step
  const cap = plan.caps?.[index]
  const unit = spendUnit(target.provider)

  if (!plan.sentByRule || cap == null || !unit || unit === 'acu') return kept
  if (!live(kept) && (kept.status !== 'completed' || spendInterrupted(kept))) return kept
  if (!kept.remote?.id || !adapter.stop) return kept
  const spent = await adapter.spend?.(target, token, kept.remote).catch(() => undefined)
  const misses = spent === undefined ? (kept.spendMisses ?? 0) + 1 : 0
  const next: Step = {
    ...kept,
    ...(spent === undefined ? {} : { spend: Math.round(spent * 100) / 100 }),
    spendMisses: misses,
  }

  if (spent === undefined && misses < MAX_MISSES)
    return next.status === 'completed' ? { ...next, status: 'waiting' } : next
  if (spent !== undefined && spent <= cap) return next
  const errorCode = spent === undefined ? 'spend_unread' : 'spend_limit'
  const stopped = { ...next, errorCode, error: errors[errorCode] } satisfies Step

  try {
    const remote = await adapter.stop(target, token, kept.remote, true)

    return remote.status === 'unknown' ? stopped : { ...stopped, status: remote.status }
  } catch {
    return stopped
  }
}
