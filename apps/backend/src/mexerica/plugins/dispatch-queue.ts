// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spendInterrupted } from './auto-watch'
import { day } from './contract'

import type { Remote } from './adapter'
import type { RecordPlan, Step } from './contract'

const lease = 180_000

export const pending = (s: Step) => ['queued', 'sending', 'running', 'waiting'].includes(s.status)
/** The number this server gives a send. A service that never answered has no number of its own. */
export const sendKey = (plan: RecordPlan, index: number) => `${plan.id}-${String(index)}`

/**
 * An uncertain step the service gave its own number to: it is read again, for a day, and never
 * sent again. Without that number, only the person can tell.
 */
export const followed = (plan: RecordPlan, index: number, s: Step) =>
  s.status === 'unknown' &&
  !s.unconfirmed &&
  Boolean(s.remote?.id) &&
  s.remote?.id !== sendKey(plan, index) &&
  Date.now() - (plan.approvedAt ?? 0) < day

export const uncertain = 'Entrega não confirmada. Confira no serviço antes de iniciar outro pedido.'
export const stale = 'A confirmação venceu. Crie outro pedido.'
const revoked = 'Acesso indisponível. O trabalho já enviado pode continuar no serviço.'

export const blocked = (step: Step, error = revoked): Step => ({
  ...step,
  status: 'cancelled',
  error,
})

/** The step after a reading: the result stays out unless the person shared it. */
export function captured(step: Step, remote: Remote): Step {
  const { summary, pr, ...receipt } = remote
  const allowed = step.result
    ? { ...receipt, ...(summary ? { summary: summary.slice(0, 8000) } : {}), ...(pr ? { pr } : {}) }
    : receipt

  return {
    ...step,
    status: remote.status,
    remote: allowed,
    error: remote.status === 'unknown' ? uncertain : undefined,
    errorCode: undefined,
  }
}

const held = (step: Step) => step.stopRequested || spendInterrupted(step)

export const settled = (plan: RecordPlan, index: number, step: Step) =>
  held(step) || !(pending(step) || followed(plan, index, step))

/**
 * A send nobody confirmed. A new instruction carries the number of the task it was meant for,
 * and that task says nothing of whether the instruction arrived.
 */
export const doubt = (plan: RecordPlan, step: Step): Step => ({
  ...step,
  status: 'unknown',
  error: uncertain,
  ...(plan.action === 'followUp' ? { unconfirmed: true as const } : {}),
})

export function reserve(plan: RecordPlan, now: number) {
  const steps = plan.steps.map((s): Step => {
    if (s.status === 'sending') return doubt(plan, s)
    if (!pending(s)) return s
    if (!plan.approvedAt || (s.status === 'queued' && now - plan.approvedAt >= day))
      return blocked(s, stale)
    if (
      s.destination === 'local' &&
      s.status === 'running' &&
      now - (s.localStartedAt ?? plan.approvedAt) > 2 * 60 * 60 * 1000
    )
      return {
        ...s,
        status: 'failed',
        error: 'O Bot não confirmou a conclusão da etapa local a tempo.',
      }
    if (s.status !== 'queued') return s
    const { after } = s
    const prior = after === undefined ? undefined : plan.steps[after]

    if (after !== undefined && prior && (held(prior) || prior.status !== 'completed'))
      return settled(plan, after, prior)
        ? blocked(s, 'Etapa anterior sem conclusão confirmada.')
        : s

    return { ...s, status: 'sending' }
  })

  return { ...plan, steps, busyUntil: now + lease }
}
