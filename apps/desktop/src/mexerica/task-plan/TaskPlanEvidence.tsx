import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import type { PlanEdit, PlanView } from './contract'
import type { FormEvent } from 'react'

type Edit = (op: PlanEdit) => void

export function TaskPlanEvidence({
  plan,
  owner,
  canSubmit,
  supportsReturnReason,
  change,
}: PlanView & { change: Edit }) {
  const [text, setText] = useState('')
  const step = plan?.steps.find((s) => !s.accepted)

  if (!step || !canSubmit) return null
  if (step.evidence)
    return owner ? (
      <ReviewEvidence change={change} supportsReturnReason={supportsReturnReason} />
    ) : (
      <p className="text-secondary">{t('Awaiting approval')}</p>
    )

  return (
    <div className="flex flex-col items-end gap-2">
      <label className="block w-full space-y-1">
        {t('Evidence for {step}', { step: step.title })}
        <textarea
          className={`${fieldClass} w-full resize-y p-2.5`}
          rows={3}
          maxLength={1200}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <Button
        size="sm"
        disabled={!text.trim()}
        onClick={() => change({ action: 'submit', evidence: text.trim() })}
      >
        {t('Submit evidence')}
      </Button>
    </div>
  )
}

function ReviewEvidence({
  change,
  supportsReturnReason,
}: {
  change: Edit
  supportsReturnReason?: boolean
}) {
  const [reason, setReason] = useState<string | null>(null)
  const requestButton = useRef<HTMLButtonElement>(null)
  const editing = supportsReturnReason && reason !== null
  const requestChanges = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (supportsReturnReason && reason === null) {
      setReason('')

      return
    }
    const text = editing ? reason?.trim() : undefined

    change(text ? { action: 'return', reason: text } : { action: 'return' })
  }

  return (
    <form className="space-y-2" onSubmit={requestChanges}>
      {editing && (
        <label className="block space-y-1">
          {t('Reason (optional)')}
          <input
            autoFocus
            className={`${fieldClass} h-9 px-3`}
            dir="auto"
            maxLength={300}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {editing && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setReason(null)
              requestButton.current?.focus()
            }}
          >
            {t('Cancel')}
          </Button>
        )}
        <Button
          ref={requestButton}
          type="submit"
          size="sm"
          variant={editing ? 'primary' : 'secondary'}
        >
          {t('Request changes')}
        </Button>
        {!editing && (
          <Button type="button" size="sm" onClick={() => change({ action: 'accept' })}>
            {t('Accept step')}
          </Button>
        )}
      </div>
    </form>
  )
}
