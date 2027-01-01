// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the check before waking adds a few lines */
import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'

import { listedConversation } from '../../components/channels/channelShared'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { clockLabel, useClockPresentation } from '../clock-format/preference'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { RoutineNoticeFields } from '../routine-notices/RoutineNoticeFields'

import { triggerAnomalyLabel } from './anomalyLabel'
import { AutomationPermissions } from './AutomationPermissions'
import { CopyAutomationButton } from './CopyAutomationButton'
import {
  canEditItemJobs,
  canEditStopPoints,
  canEditNotifyMode,
  canEditTimeout,
  initialTriggerDraft,
  MAX_STOP_POINT_CHARS,
  MAX_STOP_POINTS,
  MAX_TIMEOUT,
  MIN_TIMEOUT,
  TIMEOUT_PRESETS,
  triggerDraftExpiry,
  triggerEditPatch,
} from './editorState'
import { PersonalReadPermissions } from './PersonalReadPermissions'
import { triggerQuery, useUpdateTrigger } from './queries'
import { RehearseButton } from './RehearseButton'
import { ReserveField } from './ReserveField'
import { RunTriggerButton } from './RunTriggerButton'
import { SavingsTrialPanel } from './SavingsTrialPanel'
import { TriggerExpiryFields } from './TriggerExpiryFields'
import { TriggerInstructions } from './TriggerInstructions'
import { TriggerItemJobsField } from './TriggerItemJobsField'
import { TriggerNewsOnlyFields, TriggerNewsRuns } from './TriggerNewsOnly'
import { TriggerScheduleFields } from './TriggerScheduleFields'
import { TriggerStopPointsField } from './TriggerStopPointsField'
import { useReadsGateEditor } from './useReadsGateEditor'

import type { AgentTrigger } from '../../api/agent-trigger-types'
import type { FormEvent } from 'react'

const minutes = new Intl.NumberFormat(locale, {
  style: 'unit',
  unit: 'minute',
  unitDisplay: 'short',
})
const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const
const timeoutOptions = [
  { value: 'default', label: t('Server default') },
  ...TIMEOUT_PRESETS.map((seconds) => ({
    value: String(seconds),
    label: minutes.format(seconds / 60),
  })),
  { value: 'custom', label: t('Custom') },
]

const invalidMessage = {
  name: t('Name is required.'),
  instructions: t('Enter instructions for the Bot.'),
  schedule: t('Enter a valid five-part cron schedule.'),
  expiry: t('Choose a future date or clear the field.'),
  timeout: t('Enter a whole number from {min} to {max} seconds.', {
    min: MIN_TIMEOUT,
    max: MAX_TIMEOUT,
  }),
  stopPoints: t('Write up to {count} lines, with up to {max} characters each.', {
    count: MAX_STOP_POINTS,
    max: MAX_STOP_POINT_CHARS,
  }),
}

export function TriggerEditModal({
  teamId,
  triggerId,
  onOpenConversation,
  onClose,
}: {
  teamId: string
  triggerId: string
  onOpenConversation?: (sessionId: string) => void
  onClose: () => void
}) {
  const [viewedId, setViewedId] = useState(triggerId)
  const query = useQuery(triggerQuery(teamId, viewedId))
  const [edition, setEdition] = useState(0)

  useEffect(() => {
    if (query.error) toast.apiError(t('Could not load automations'), query.error)
  }, [query.error])

  if (query.isFetchedAfterMount && query.data?.canManage) {
    return (
      <TriggerEditForm
        key={`${viewedId}:${String(edition)}`}
        teamId={teamId}
        onReload={async () => {
          const refreshed = await query.refetch()

          if (refreshed.isSuccess) setEdition((version) => version + 1)
        }}
        initial={query.data}
        onCopied={setViewedId}
        onOpenConversation={onOpenConversation}
        onClose={onClose}
      />
    )
  }

  return (
    <Modal open onClose={onClose} title={t('Edit automation')} width={540}>
      <ModalBody>
        {query.isError ? (
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {t('Try again')}
          </Button>
        ) : (
          <p role="status" className="text-sm text-secondary">
            {query.isFetchedAfterMount ? t('Read-only') : t('Loading…')}
          </p>
        )}
      </ModalBody>
    </Modal>
  )
}

function TriggerEditForm({
  teamId,
  onReload,
  initial,
  onCopied,
  onOpenConversation,
  onClose,
}: {
  teamId: string
  initial: AgentTrigger
  onCopied: (id: string) => void
  onReload: () => Promise<void>
  onOpenConversation?: (sessionId: string) => void
  onClose: () => void
}) {
  useClockPresentation()
  const [trigger] = useState(initial)
  const target = listedConversation(teamId, trigger.targetSessionId)
  const botId = target && isBotRow(target) ? target.sessionId : undefined
  const [baseline] = useState(() => initialTriggerDraft(trigger))
  const [draft, setDraft] = useState(() => initialTriggerDraft(trigger))
  const [invalid, setInvalid] = useState<keyof typeof invalidMessage>()
  const mutation = useUpdateTrigger(teamId)
  const gate = useReadsGateEditor(teamId, trigger, mutation.isPending)
  const saving = useRef(false)
  const form = useId()
  const formElement = useRef<HTMLFormElement>(null)
  const expiryId = useId()
  const timeoutId = useId()
  const latestAnomaly = trigger.runAnomalies?.at(-1)
  const edit = triggerEditPatch(trigger, draft, new Date())
  const changed =
    gate.changed ||
    (edit.problem
      ? Object.values(draft).some((value, index) => value !== Object.values(baseline)[index])
      : Object.keys(edit.patch).length > 0)

  useEffect(() => {
    if (invalid) formElement.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [invalid])

  /** Whether what is in the form is now stored. */
  async function save(): Promise<boolean> {
    if (saving.current) return false
    const expiryField = formElement.current?.ownerDocument.getElementById(expiryId)

    if (expiryField?.matches(':invalid')) {
      expiryField.focus()
      toast.error(invalidMessage.expiry)

      return false
    }
    const result = triggerEditPatch(trigger, draft, new Date())

    if (result.problem) {
      setInvalid(result.problem)
      toast.error(invalidMessage[result.problem])

      return false
    }
    const patch = gate.save(result.patch)

    if (!patch || !Object.keys(patch).length) return false
    saving.current = true
    try {
      await mutation.mutateAsync({ id: trigger.id, patch })

      return true
    } catch {
      return false
    } finally {
      saving.current = false
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (changed) void save().then((saved) => saved && onClose())
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving.current) onClose()
      }}
      title={t('Edit automation')}
      width={540}
      footer={
        <ModalFooter>
          <Button variant="ghost" disabled={mutation.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form={form}
            disabled={mutation.isPending || !changed}
          >
            {mutation.isPending ? t('Saving…') : t('Save changes')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <form ref={formElement} id={form} noValidate onSubmit={submit} className="text-sm">
          <fieldset className="min-w-0 space-y-4" disabled={mutation.isPending}>
            <label className="block space-y-1 text-secondary">
              <span>{t('Name')}</span>
              <input
                className={`${fieldClass} block h-9`}
                maxLength={100}
                required
                value={draft.name}
                aria-invalid={invalid === 'name' || undefined}
                onChange={(event) => {
                  setInvalid(undefined)
                  setDraft({ ...draft, name: event.target.value })
                }}
              />
            </label>
            <TriggerInstructions
              value={draft.instructions}
              name={draft.name}
              invalid={invalid === 'instructions'}
              mail={
                trigger.triggerType === 'composio' &&
                trigger.composio?.event === 'gmail.new_message'
              }
              onChange={(instructions) => {
                setInvalid(undefined)
                setDraft({ ...draft, instructions })
              }}
            />
            {trigger.eventOnlyMessage && (
              <p className="text-xs leading-5 text-status-warning">
                {t(
                  'This automation uses only the incoming text. For the Bot to act, write what it should do, for example: Do what the text below asks.',
                )}
              </p>
            )}
            {canEditStopPoints(trigger) && (
              <TriggerStopPointsField
                value={draft.stopPoints}
                invalid={invalid === 'stopPoints'}
                onChange={(stopPoints) => {
                  setInvalid(undefined)
                  setDraft({ ...draft, stopPoints })
                }}
              />
            )}
            {canEditItemJobs(trigger) && (
              <TriggerItemJobsField
                teamId={teamId}
                triggerId={trigger.id}
                value={draft.itemJobs}
                saved={trigger.itemJobs === true}
                disabled={mutation.isPending}
                onChange={(itemJobs) => setDraft({ ...draft, itemJobs })}
                quote={
                  trigger.quoteEditable || trigger.requireQuote
                    ? {
                        value: draft.requireQuote,
                        canEnable: trigger.quoteEditable === true,
                        onChange: (requireQuote) => setDraft({ ...draft, requireQuote }),
                      }
                    : undefined
                }
                onOpenConversation={onOpenConversation}
              />
            )}
            {trigger.triggerType === 'cron' && (
              <TriggerScheduleFields
                expression={draft.expression}
                zone={draft.zone}
                expiry={triggerDraftExpiry(draft.expiry, baseline.expiry, trigger.expiresAt)}
                expiryFieldId={expiryId}
                scheduleChanged={
                  draft.expiry !== baseline.expiry ||
                  draft.expression.trim() !== baseline.expression.trim() ||
                  draft.zone !== baseline.zone
                }
                invalid={invalid === 'schedule'}
                onChange={(expression, zone) => {
                  setInvalid(undefined)
                  setDraft({ ...draft, expression, zone })
                }}
              />
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TriggerExpiryFields
                id={expiryId}
                value={draft.expiry}
                invalid={invalid === 'expiry'}
                onChange={(expiry) => {
                  setInvalid(undefined)
                  setDraft({ ...draft, expiry })
                }}
              />
              {canEditTimeout(trigger) && (
                <div className="space-y-1">
                  <label htmlFor={timeoutId} className="text-secondary">
                    {t('Time limit per run')}
                  </label>
                  <AppSelect
                    id={timeoutId}
                    value={draft.timeout}
                    options={timeoutOptions}
                    onValueChange={(timeout) => {
                      setInvalid(undefined)
                      setDraft({ ...draft, timeout })
                    }}
                  />
                  {draft.timeout === 'custom' && (
                    <label className="block space-y-1 text-secondary">
                      <span>{t('Duration in seconds')}</span>
                      <input
                        className={`${fieldClass} block h-9`}
                        type="number"
                        min={MIN_TIMEOUT}
                        max={MAX_TIMEOUT}
                        step={1}
                        value={draft.customSeconds}
                        aria-invalid={invalid === 'timeout' || undefined}
                        onChange={(event) => {
                          setInvalid(undefined)
                          setDraft({ ...draft, customSeconds: event.target.value })
                        }}
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
            {canEditNotifyMode(trigger) && (
              <TriggerNewsOnlyFields
                checked={draft.newsOnly}
                disabled={mutation.isPending}
                onChange={(newsOnly) => setDraft({ ...draft, newsOnly })}
              />
            )}
            {trigger.completionNoticeOffered && (
              <RoutineNoticeFields teamId={teamId} triggerId={trigger.id} unsaved={changed} />
            )}
            {trigger.reserve !== undefined && !draft.itemJobs && (
              <ReserveField
                value={draft.reserve}
                disabled={mutation.isPending}
                until={trigger.reserveUntil}
                outcome={trigger.reserveOutcome}
                onChange={(reserve) => setDraft({ ...draft, reserve })}
              />
            )}
            {gate.shown && (
              <SavingsTrialPanel
                teamId={teamId}
                userId={trigger.userId}
                triggerId={trigger.id}
                disabled={changed}
                onReview={(taskId) => gate.reviewTrial(taskId)}
              />
            )}
            {gate.fields}
            {trigger.triggerType === 'cron' && (
              <PersonalReadPermissions
                teamId={teamId}
                triggerId={trigger.id}
                unsaved={changed}
                editorRevision={trigger.configRevision ?? 0}
                onReload={onReload}
              />
            )}
            {(trigger.triggerType === 'cron' || trigger.triggerType === 'place') && (
              <AutomationPermissions
                teamId={teamId}
                triggerId={trigger.id}
                botId={botId}
                unsaved={changed}
              />
            )}
            <div className="space-y-1 border-t border-line-control pt-3 text-xs text-secondary">
              <p>{t('Past runs are kept.')}</p>
              <p>
                {trigger.lastRunAt
                  ? `${t('Last run')}: ${clockLabel(trigger.lastRunAt, dateTime)}`
                  : t('No runs yet')}
              </p>
              {latestAnomaly && (
                <p>
                  {clockLabel(latestAnomaly.at, dateTime)} ·{' '}
                  {triggerAnomalyLabel(latestAnomaly.reason, latestAnomaly.readsDrop)}
                </p>
              )}
              {trigger.canRunNow && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <RunTriggerButton
                    teamId={teamId}
                    trigger={trigger}
                    disabled={changed}
                    onOpenConversation={onOpenConversation}
                  />
                  {trigger.triggerType === 'cron' && (
                    <RehearseButton
                      teamId={teamId}
                      trigger={trigger}
                      unsaved={changed}
                      onSave={save}
                      onStarted={(sessionId) => {
                        onClose()
                        if (sessionId) onOpenConversation?.(sessionId)
                      }}
                    />
                  )}
                  {trigger.canCopy && (
                    <CopyAutomationButton
                      teamId={teamId}
                      trigger={trigger}
                      disabled={changed || mutation.isPending}
                      onSaved={onCopied}
                    />
                  )}
                  {changed && <span role="status">{t('Save before running.')}</span>}
                </div>
              )}
              <TriggerNewsRuns
                runs={trigger.newsRuns}
                teamId={teamId}
                onOpenConversation={
                  !changed && onOpenConversation
                    ? (id) => {
                        onClose()
                        onOpenConversation(id)
                      }
                    : undefined
                }
              />
            </div>
          </fieldset>
        </form>
      </ModalBody>
    </Modal>
  )
}
