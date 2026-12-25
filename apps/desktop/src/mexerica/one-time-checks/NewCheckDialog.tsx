import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { clearFailureNotice, keepFailureNotice } from '../failureNotice'
import { DateInput } from '../personal-tasks/DateField'
import { TriggerTimeFields } from '../trigger-editor/TriggerTimeFields'

import { checkInput } from './contract'
import { createCheck } from './queries'

import type { CheckDraft, DraftProblem, NewCheck } from './contract'

const PROBLEM: Record<DraftProblem, () => string> = {
  missing: () => t('Fill in the name and the conversation.'),
  url: () => t('Use an address that starts with https:// and has no password.'),
  time: () => t('Choose a time in the future.'),
  consent: () => t('Allow the check before you schedule it.'),
}

/** The next full hour on this computer's clock, as the form keeps it. */
function nextHour(): string {
  const at = new Date(Date.now() + 3_600_000)
  const two = (value: number) => String(value).padStart(2, '0')

  return `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:00`
}

export function NewCheckDialog({
  teamId,
  conversations,
  onCreated,
  onClose,
}: {
  teamId: string
  conversations: { sessionId: string; title: string }[]
  onCreated: () => void
  onClose: () => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<CheckDraft>(() => ({
    sessionId: conversations[0]?.sessionId ?? '',
    label: '',
    url: '',
    at: nextHour(),
    contains: '',
    consent: false,
  }))
  const [problem, setProblem] = useState<DraftProblem | null>(null)
  const notice = `new-check:${teamId}`
  const save = useMutation({
    mutationFn: (check: NewCheck) => createCheck(teamId, check),
    onSuccess: () => {
      clearFailureNotice(notice)
      onCreated()
    },
    onError: (error) =>
      keepFailureNotice(
        notice,
        toast.apiError(t('Could not schedule the check'), error, {
          fallback: t('Check your connection and try again.'),
        }),
      ),
  })
  const [day, time] = draft.at.split('T')
  const change = (next: Partial<CheckDraft>) => {
    setProblem(null)
    // The consent is for what was on screen: changing what runs asks for it again.
    setDraft({ ...draft, consent: false, ...next })
  }

  return (
    <Modal open title={t('New check')} onClose={save.isPending ? undefined : onClose}>
      <form
        className="space-y-3 px-4 pb-4 pt-3 text-sm"
        onSubmit={(event) => {
          event.preventDefault()
          if (save.isPending) return
          const input = checkInput(draft, new Date())

          if ('problem' in input) setProblem(input.problem)
          else save.mutate(input.value)
        }}
      >
        <label className="block space-y-1 text-secondary">
          <span>{t('Name')}</span>
          <input
            className={`${fieldClass} block h-9`}
            maxLength={120}
            value={draft.label}
            onChange={(event) => change({ label: event.target.value })}
          />
        </label>
        <label className="block space-y-1 text-secondary">
          <span>{t('Address')}</span>
          <input
            className={`${fieldClass} block h-9`}
            dir="ltr"
            inputMode="url"
            maxLength={2048}
            placeholder="https://"
            value={draft.url}
            aria-invalid={problem === 'url' || undefined}
            onChange={(event) => change({ url: event.target.value })}
          />
        </label>
        <label className="block space-y-1 text-secondary">
          <span>
            {t('Text to find')} · {t('Optional')}
          </span>
          <input
            className={`${fieldClass} block h-9`}
            maxLength={512}
            value={draft.contains}
            onChange={(event) => change({ contains: event.target.value })}
          />
        </label>
        <div className="space-y-1">
          <label htmlFor={`${id}-chat`} className="text-secondary">
            {t('Conversation')}
          </label>
          <AppSelect
            id={`${id}-chat`}
            value={draft.sessionId}
            options={conversations.map((row) => ({ value: row.sessionId, label: row.title }))}
            onValueChange={(sessionId) => change({ sessionId })}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-day`} className="text-secondary">
            {t('Date')}
          </label>
          <DateInput
            id={`${id}-day`}
            label={t('Date')}
            formField
            value={day}
            invalid={problem === 'time'}
            change={(next) => change({ at: `${next}T${time}` })}
          />
        </div>
        <TriggerTimeFields value={time} onChange={(next) => change({ at: `${day}T${next}` })} />
        <label className="flex items-start gap-2 text-secondary">
          <Checkbox
            className="mt-0.5"
            checked={draft.consent}
            aria-invalid={problem === 'consent' || undefined}
            onCheckedChange={(consent) => change({ consent })}
          />
          <span>
            {t('I allow the server to open this address once, at this time, and only to read it.')}
          </span>
        </label>
        {problem && (
          <p role="alert" className="text-xs text-status-danger">
            {PROBLEM[problem]()}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={save.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {t('Schedule check')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
