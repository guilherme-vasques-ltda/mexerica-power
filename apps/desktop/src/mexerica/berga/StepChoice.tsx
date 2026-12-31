// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import type { BergaChoice, BergaStep } from './step-types'

function whereAndWhy({ machine, model, why, insteadOf }: BergaChoice) {
  const ai = model ? `${machine} (${model})` : machine

  switch (why) {
    case 'step':
      return t('AI: {ai}, chosen in this request', { ai })
    case 'rule':
      return t('AI: {ai}, by this Agent’s rule', { ai })
    case 'own':
      return t('AI: {ai}, this Agent’s usual AI', { ai })
    case 'fallback':
      return t('AI: {ai}, because {first} was not available', { ai, first: insteadOf ?? '' })
  }
}

/** One line: which AI runs the step and why, how much of its limit was used, and who shares it. */
export function StepChoice({ step }: { step: Pick<BergaStep, 'choice' | 'routingReason'> }) {
  const { choice, routingReason } = step

  if (!choice && !routingReason) return null

  return (
    <p className="mt-0.5 break-words text-secondary">
      {choice
        ? [
            whereAndWhy(choice),
            choice.usedPercent === undefined
              ? t('limit usage not reported')
              : t('{percent}% of the limit used at the start', { percent: choice.usedPercent }),
            ...(choice.sharedWith.length
              ? [t('limit shared with {names}', { names: choice.sharedWith.join(', ') })]
              : []),
          ].join(' · ')
        : routingReason}
    </p>
  )
}
