import { useEffect, useId, useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { scheduleSummary } from '../../views/triggers/cron'
import { viewerTimeZone } from '../../views/triggers/cronTime'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { useCreateTrigger } from '../trigger-editor/queries'
import { TriggerScheduleFields } from '../trigger-editor/TriggerScheduleFields'

import { dedupeKeys, newAutomationInput } from './newAutomation'
import { nextRunLine } from './nextRunLine'

import type { AgentTrigger } from '../../api/agent-trigger-types'
import type { NewAutomationDraft, NewAutomationProblem } from './newAutomation'
import type { SyntheticEvent } from 'react'

const PROBLEM: Record<NewAutomationProblem, string> = {
  name: t('Name is required.'),
  instructions: t('Enter instructions for the Bot.'),
  conversation: t('Choose a conversation'),
  schedule: t('Enter a valid five-part cron schedule.'),
}

function reportRefusal(error: unknown) {
  const title = t('Could not create the automation')
  const { code } = parseAtlasError(error)

  if (code === 'team_trigger_quota_exceeded')
    toast.error(
      title,
      t(
        'This team has reached its limit of active automations. Pause or delete one and try again.',
      ),
    )
  else if (code === 'invalid_target_session')
    toast.error(title, t('This conversation cannot be used. Choose another one.'))
  else if (code === 'automation_copy_stale' || code === 'automation_copy_unavailable')
    toast.error(title, t('Reopen the automation and check whether it can still be copied.'))
  else toast.apiError(title, error, { fallback: t('Check your connection and try again.') })
}

type CopyAutomation = {
  source: AgentTrigger
  onSaved: (id: string) => void
  destinationsLoading: boolean
  retryDestinations?: () => void
}

export function NewAutomationDialog({
  teamId,
  expression,
  conversations,
  copy,
  onClose,
}: {
  teamId: string
  expression: string
  conversations: { sessionId: string; title: string }[]
  copy?: CopyAutomation
  onClose: () => void
}) {
  const id = useId()
  const form = useRef<HTMLFormElement>(null)
  const [keyOf] = useState(() => dedupeKeys())
  const [problem, setProblem] = useState<NewAutomationProblem>()
  const [draft, setDraft] = useState<NewAutomationDraft>(() => ({
    name: copy ? t('Copy of {title}', { title: copy.source.name }).slice(0, 100) : '',
    instructions: copy?.source.messageTemplate ?? '',
    // With several, the person says which: it will write there on its own.
    sessionId: !copy && conversations.length === 1 ? conversations[0].sessionId : '',
    expression,
    zone: copy ? (copy.source.timeZone ?? 'UTC') : viewerTimeZone(),
  }))
  const saving = useRef(false)
  const present = useRef(false)
  const create = useCreateTrigger(teamId)

  useEffect(() => {
    present.current = true

    return () => {
      present.current = false
    }
  }, [])

  useEffect(() => {
    if (problem) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [problem])

  function change(next: Partial<NewAutomationDraft>) {
    setProblem(undefined)
    setDraft({ ...draft, ...next })
  }

  async function submit(event: SyntheticEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (saving.current) return
    const result = newAutomationInput(draft, new Date())

    if (result.problem) {
      setProblem(result.problem)

      return
    }
    saving.current = true

    try {
      const input = copy
        ? {
            ...result.input,
            copyFrom: { id: copy.source.id, configRevision: copy.source.configRevision ?? 0 },
          }
        : result.input

      const made = await create.mutateAsync({ ...input, dedupeKey: keyOf(input) })

      if (!present.current) return
      if (copy) toast.success(t('Copy saved.'))
      else toast.success(t('Automation created'), nextRunLine(made))
      onClose()
      if (copy) copy.onSaved(made.id)
    } catch (error) {
      if (present.current) reportRefusal(error)
    } finally {
      saving.current = false
    }
  }

  const busy = create.isPending
  const next = nextRunLine(
    { triggerType: 'cron', cronExpression: draft.expression, timeZone: draft.zone },
    draft.zone,
  )

  return (
    <Modal
      open
      title={copy ? t('Duplicate automation') : t('New automation')}
      width={540}
      onClose={busy ? undefined : onClose}
      footer={
        <ModalFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form={`${id}-form`} disabled={busy}>
            {busy ? t('Creating…') : copy ? t('Save draft') : t('Create automation')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <form
          ref={form}
          id={`${id}-form`}
          noValidate
          onSubmit={(event) => void submit(event)}
          className="text-sm"
        >
          <fieldset className="space-y-4" disabled={busy}>
            <label className="block space-y-1 text-secondary">
              <span>{t('Name')}</span>
              <input
                className={`${fieldClass} block h-9`}
                maxLength={100}
                value={draft.name}
                aria-invalid={problem === 'name' || undefined}
                onChange={(event) => change({ name: event.target.value })}
              />
            </label>
            <label className="block space-y-1 text-secondary">
              <span>{t('What should the Bot do?')}</span>
              <textarea
                className={`${fieldClass} block min-h-20 resize-y py-2`}
                value={draft.instructions}
                aria-invalid={problem === 'instructions' || undefined}
                onChange={(event) => change({ instructions: event.target.value })}
              />
            </label>
            <div className="space-y-1">
              <label htmlFor={`${id}-chat`} className="text-secondary">
                {t('Conversation')}
              </label>
              <AppSelect
                id={`${id}-chat`}
                value={draft.sessionId}
                disabled={!conversations.length}
                placeholder={
                  conversations.length
                    ? t('Choose a conversation')
                    : copy?.destinationsLoading
                      ? t('Loading…')
                      : t('No conversations to show.')
                }
                options={conversations.map((row) => ({ value: row.sessionId, label: row.title }))}
                onValueChange={(sessionId) => change({ sessionId })}
              />
              {copy?.retryDestinations && (
                <Button type="button" variant="secondary" onClick={copy.retryDestinations}>
                  {t('Try again')}
                </Button>
              )}
            </div>
            {copy ? (
              <div className="space-y-1 text-xs text-secondary">
                <p>{scheduleSummary(copy.source)}</p>
                <p>
                  {t(
                    'Review the instructions and choose a private conversation. The copy uses that conversation’s connections and stays paused.',
                  )}
                </p>
              </div>
            ) : (
              <>
                <TriggerScheduleFields
                  expression={draft.expression}
                  zone={draft.zone}
                  invalid={problem === 'schedule'}
                  onChange={(next, zone) => change({ expression: next, zone })}
                />
                {next && <p className="text-xs text-secondary">{next}</p>}
              </>
            )}
            {problem && (
              <p role="alert" className="text-xs text-status-danger">
                {PROBLEM[problem]}
              </p>
            )}
          </fieldset>
        </form>
      </ModalBody>
    </Modal>
  )
}
