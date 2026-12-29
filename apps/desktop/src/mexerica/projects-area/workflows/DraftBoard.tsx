import { ArrowDown, ArrowUp, Plus } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { newAgentStep, newApprovalStep, stepText } from './draft-steps'
import { WORKFLOW_LIMITS } from './model'

import type { DraftStep } from './draft-steps'
import type { WorkflowStage } from './model'

export function StepSummary({ steps }: { steps: WorkflowStage[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-1.5 text-[12px] text-secondary">
      {steps.map(({ key, title, kind }, index) => (
        <li key={key} className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-link">{index + 1}.</span>
          <span className="min-w-0 break-words rounded-md bg-surface-sunken px-2 py-1">
            {title || (kind === 'human_approval' ? t('Approval') : t('Untitled'))}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function DraftBoard({
  steps,
  onChange,
  onUndo,
}: {
  steps: DraftStep[]
  onChange: (steps: DraftStep[]) => void
  onUndo?: () => void
}) {
  const update = (index: number, step: DraftStep) =>
    onChange(steps.map((before, slot) => (slot === index ? step : before)))
  const move = (index: number, by: number) => {
    const to = index + by
    const copy = steps.slice()
    const source = copy[index]
    const target = copy[to]

    if (!source || !target) return
    copy[index] = target
    copy[to] = source
    onChange(copy)
  }

  return (
    <div className="space-y-3">
      <StepSummary steps={steps} />
      <ol aria-label={t('Steps')} className="space-y-3">
        {steps.map((step, index) => (
          <li key={step.key} className="space-y-2 rounded-md border border-line-control p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="grow text-secondary">
                {index + 1}. {step.kind === 'agent_step' ? t('Agent') : t('Approval')}
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('Move up')}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUp className="size-4" aria-hidden />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('Move down')}
                disabled={index === steps.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown className="size-4" aria-hidden />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onChange(steps.filter((item) => item.key !== step.key))}
              >
                {t('Remove')}
              </Button>
            </div>
            <label className="block">
              {t('Title')}
              <input
                className={`${fieldClass} h-9 w-full px-3`}
                maxLength={WORKFLOW_LIMITS.stageTitle}
                value={step.title}
                onChange={(event) => update(index, { ...step, title: event.target.value })}
              />
            </label>
            <label className="block">
              {step.kind === 'agent_step' ? t('Instructions') : t('Approval')}
              <textarea
                className={`${fieldClass} min-h-16 w-full p-2`}
                maxLength={
                  step.kind === 'agent_step' ? WORKFLOW_LIMITS.instructions : WORKFLOW_LIMITS.prompt
                }
                value={stepText(step)}
                onChange={(event) => {
                  const value = event.target.value

                  update(
                    index,
                    step.kind === 'agent_step'
                      ? { ...step, instructions: value }
                      : { ...step, prompt: value },
                  )
                }}
              />
            </label>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={steps.length >= WORKFLOW_LIMITS.maxStages}
          onClick={() => onChange([...steps, newAgentStep()])}
        >
          <Plus aria-hidden className="size-3.5" />
          {t('Add step')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={steps.length >= WORKFLOW_LIMITS.maxStages}
          onClick={() => onChange([...steps, newApprovalStep()])}
        >
          <Plus aria-hidden className="size-3.5" />
          {t('Add approval step')}
        </Button>
        {onUndo && (
          <Button size="sm" variant="ghost" onClick={onUndo}>
            {t('Undo')}
          </Button>
        )}
      </div>
    </div>
  )
}
