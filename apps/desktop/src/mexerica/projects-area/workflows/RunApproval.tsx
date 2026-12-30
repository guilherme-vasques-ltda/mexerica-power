import { useCallback, useId, useRef, useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { GUIDANCE_LIMIT } from './model'

import type { WorkflowStage } from './model'

export type ApprovalAnswer = { decision: 'approve' | 'reject' | 'return'; guidance?: string }

export function RunApproval({
  stage,
  workflowName,
  createdAt,
  when,
  rejectTarget,
  reviewTarget,
  agentName,
  busy,
  onAnswer,
}: {
  stage: Extract<WorkflowStage, { kind: 'human_approval' }>
  workflowName: string
  createdAt: string
  when: string
  rejectTarget?: string
  reviewTarget?: string
  agentName?: string
  busy: boolean
  onAnswer: (answer: ApprovalAnswer) => Promise<void>
}) {
  const guidanceId = useId()
  const [rejecting, setRejecting] = useState(false)
  const [returning, setReturning] = useState(false)
  const [guidance, setGuidance] = useState('')
  const returnButton = useRef<HTMLButtonElement>(null)
  const focusGuidance = useCallback((field: HTMLTextAreaElement | null) => field?.focus(), [])
  const end = stage.onReject === null
  const rejectLabel = end
    ? t('Reject and end')
    : rejectTarget
      ? t('Return to {stage}', { stage: rejectTarget })
      : t('Reject')

  return (
    <div className="space-y-2">
      <p className="text-[13px] text-main">{stage.prompt}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={busy || returning}
          onClick={() => void onAnswer({ decision: 'approve' })}
        >
          {t('Approve')}
        </Button>
        {reviewTarget && !returning && (
          <Button
            ref={returnButton}
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => setReturning(true)}
          >
            {t('Send back for review')}
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || returning}
          onClick={() => (end ? setRejecting(true) : void onAnswer({ decision: 'reject' }))}
        >
          {rejectLabel}
        </Button>
      </div>
      {returning && reviewTarget && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy && guidance.trim())
              void onAnswer({ decision: 'return', guidance: guidance.trim() })
          }}
        >
          <p className="text-[12.5px] text-secondary">
            {t('Return to {stage}', { stage: reviewTarget })}
            {' · '}
            {agentName
              ? t('Agent: {name}', { name: agentName })
              : t('The same Agent reviews it again.')}
          </p>
          <label htmlFor={guidanceId} className="block text-[13px] text-main">
            {t('What should change?')}
          </label>
          <textarea
            id={guidanceId}
            ref={focusGuidance}
            value={guidance}
            onChange={(event) => setGuidance(event.target.value)}
            disabled={busy}
            maxLength={GUIDANCE_LIMIT}
            required
            rows={3}
            className={`${fieldClass} w-full p-2 text-[13px]`}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy || !guidance.trim()}>
              {t('Send back for review')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setReturning(false)
                requestAnimationFrame(() => returnButton.current?.focus())
              }}
            >
              {t('Cancel')}
            </Button>
          </div>
        </form>
      )}
      <AppAlertDialog
        open={rejecting}
        destructive
        title={t('Reject and end')}
        description={
          <>
            <p className="font-medium text-main [overflow-wrap:anywhere]">
              <bdi>{workflowName}</bdi>
            </p>
            {when && <time dateTime={createdAt}>{t('Created {time}', { time: when })}</time>}
            <p className="mt-2">{t('This attempt ends here. The work will not be redone.')}</p>
          </>
        }
        confirmLabel={t('Reject and end')}
        onConfirm={() => onAnswer({ decision: 'reject' })}
        onClose={() => setRejecting(false)}
      />
    </div>
  )
}
