import { useId, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { t } from '../../../i18n'

import { checkApprovalCoverage } from './draft-steps'
import { WORKFLOW_LIMITS } from './model'

import type { DraftStep } from './draft-steps'

export function DraftApprovalCheck({
  steps,
  onEditSteps,
  onAddApproval,
}: {
  steps: DraftStep[]
  onEditSteps: () => void
  onAddApproval: () => void
}) {
  const [open, setOpen] = useState(false)
  const [changes, setChanges] = useState<ReadonlySet<string>>(() => new Set())
  const panelId = useId()

  if (!steps.some((step) => step.kind === 'agent_step')) return null
  const coverage = checkApprovalCoverage(steps, changes)

  return (
    <div className="space-y-2.5">
      <Button
        size="sm"
        variant="secondary"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
      >
        {t('Check approval order')}
      </Button>
      {open && (
        <div id={panelId} className="space-y-2.5">
          <fieldset className="space-y-1.5">
            <legend className="mb-1.5 font-medium text-main">
              {t('Mark the Agent steps that can change the deliverable.')}
            </legend>
            {steps.map(
              (step, index) =>
                step.kind === 'agent_step' && (
                  <label key={step.key} className="flex items-center gap-2">
                    <Checkbox
                      checked={changes.has(step.key)}
                      onCheckedChange={(checked) => {
                        const next = new Set(changes)

                        if (checked) next.add(step.key)
                        else next.delete(step.key)
                        setChanges(next)
                      }}
                    />
                    <span className="min-w-0 break-words">
                      {index + 1}. <bdi>{step.title.trim() || t('Untitled')}</bdi>
                    </span>
                  </label>
                ),
            )}
          </fieldset>
          <p className="text-[12px] text-tertiary">
            {t('This check uses the draft order. A skipped step may already have made changes.')}
          </p>
          <div role="status" className="space-y-1.5">
            {coverage.state === 'covered' && (
              <p>{t('An approval follows the last marked step.')}</p>
            )}
            {coverage.state === 'uncovered' && (
              <>
                <p className="font-medium text-warning">
                  {t(
                    'This path ends without approval after a step that may change the deliverable.',
                  )}
                </p>
                <ol start={coverage.start + 1} className="list-decimal space-y-1 ps-5">
                  {coverage.path.map((step) => (
                    <li key={step.key} className="break-words">
                      <span dir="auto" className="font-medium text-main">
                        {step.title.trim() || t('Untitled')}
                      </span>
                      {' · '}
                      {step.kind === 'human_approval'
                        ? t('Approval')
                        : changes.has(step.key)
                          ? t('May change the deliverable')
                          : t('Agent')}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
          {coverage.state === 'uncovered' && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={onEditSteps}>
                {t('Go to steps')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={steps.length >= WORKFLOW_LIMITS.maxStages}
                onClick={onAddApproval}
              >
                {t('Add approval step')}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
