// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppSelect } from '../../components/ui/select'
import { aiChoiceWords } from './ai-choice-copy.ts'
import { skyLanguage } from './copy.ts'
import { isPlanningPreference } from '../../../../../packages/skyberga/src/planning-ai.ts'

import type {
  PlanningAiView,
  PlanningPreference,
} from '../../../../../packages/skyberga/src/planning-ai.ts'

export function AiChoice({
  state,
  disabled,
  onChoose,
}: {
  state: PlanningAiView
  disabled?: boolean
  onChoose: (preference: PlanningPreference) => void
}) {
  const words = aiChoiceWords(skyLanguage())
  const { preference, effective } = state

  return (
    <div className="space-y-1.5 text-[13px]">
      <AppSelect
        ariaLabel={words.label}
        disabled={disabled}
        value={preference}
        options={[
          { value: 'fast', label: words.fast },
          { value: 'agent', label: words.agent },
        ]}
        onValueChange={(value) => {
          if (isPlanningPreference(value) && value !== preference) onChoose(value)
        }}
      />
      <p role="status" className="text-secondary">
        {words.active}: <bdi>{effective.label ?? words.agent}</bdi>
      </p>
      {preference === 'fast' && effective.source === 'agent' && effective.fallback && (
        <p className={effective.fallback === 'consent' ? 'text-secondary' : 'text-status-warning'}>
          {words.reasons[effective.fallback]}
        </p>
      )}
    </div>
  )
}
