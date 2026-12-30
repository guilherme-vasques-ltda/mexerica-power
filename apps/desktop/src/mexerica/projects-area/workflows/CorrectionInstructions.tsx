import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { WORKFLOW_LIMITS } from './model'

import type { DraftStep } from './draft-steps'

type AgentStep = Extract<DraftStep, { kind: 'agent_step' }>

export function CorrectionInstructions({
  original,
  revised,
  revision,
  onChange,
}: {
  original: AgentStep
  revised: AgentStep
  revision: number
  onChange: (value: string) => void
}) {
  return (
    <section className="space-y-3">
      <p>
        {t('Version')} <bdi>{revision}</bdi> ·{' '}
        {t('Update the instructions for {step} to save a draft.', { step: original.title })}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <p className="font-medium text-main">{t('Before')}</p>
          <p className="min-h-20 whitespace-pre-wrap break-words rounded-md bg-surface-sunken p-2">
            {original.instructions}
          </p>
        </div>
        <label className="block font-medium text-main">
          {t('After')} · {t('Instructions')}
          <textarea
            className={`${fieldClass} min-h-20 w-full p-2 font-normal`}
            maxLength={WORKFLOW_LIMITS.instructions}
            value={revised.instructions}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>
      </div>
      <p>{t('Preview only. No steps run.')}</p>
    </section>
  )
}
