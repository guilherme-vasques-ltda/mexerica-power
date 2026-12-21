// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spendInterrupted } from './auto-watch'
import { day } from './contract'

import type { RecordPlan, Step } from './contract'

const lease = 180_000

export const pending = (s: Step) => ['queued', 'sending', 'running', 'waiting'].includes(s.status)
export const uncertain = 'Entrega não confirmada. Confira no serviço antes de iniciar outro pedido.'
export const stale = 'A confirmação venceu. Crie outro pedido.'
const revoked = 'Acesso indisponível. O trabalho já enviado pode continuar no serviço.'

export const blocked = (step: Step, error = revoked): Step => ({
  ...step,
  status: 'cancelled',
  error,
})

const held = (step: Step) => step.stopRequested || spendInterrupted(step)

export const settled = (step: Step) => held(step) || !pending(step)

export function reserve(plan: RecordPlan, now: number) {
  const steps = plan.steps.map((s): Step => {
    if (s.status === 'sending') return { ...s, status: 'unknown', error: uncertain }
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
    const prior = s.after === undefined ? undefined : plan.steps[s.after]

    if (prior && (held(prior) || prior.status !== 'completed'))
      return settled(prior) ? blocked(s, 'Etapa anterior sem conclusão confirmada.') : s

    return { ...s, status: 'sending' }
  })

  return { ...plan, steps, busyUntil: now + lease }
}
