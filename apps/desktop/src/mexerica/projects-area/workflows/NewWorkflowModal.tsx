import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { LoadFailed } from '../../../views/settings/shared'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { useTeamConversations } from '../useTeamConversations'

import { createWorkflow } from './client'
import { ConfirmationFields } from './ConfirmationFields'
import { notifyWorkflowError } from './errors'
import {
  templateDescription,
  templateStageSummary,
  templateTitle,
  workflowStagesFromTemplate,
} from './labels'
import {
  DEFAULT_CONCURRENT_RUNS,
  isConfirmationReference,
  isWorkflowId,
  WORKFLOW_LIMITS,
} from './model'
import { refreshWorkflows, workflowConversations, workflowTemplatesQuery } from './queries'

import type { ConfirmationFieldsValue } from './ConfirmationFields'
import type { WorkflowTemplate } from './model'

const MAX_RUNS = WORKFLOW_LIMITS.maxConcurrentRuns
const isMaxRuns = (raw: string) => {
  const value = Number(raw)

  return Number.isInteger(value) && value >= 1 && value <= MAX_RUNS
}

function formProblem(
  selected: WorkflowTemplate | undefined,
  name: string,
  sessionId: string,
  validMax: boolean,
  validConfirmation: boolean,
): string | null {
  if (!selected) return null
  if (!name.trim()) return t('Fill in the name to create')
  if (!sessionId) return t('Choose a conversation to create')
  if (!validMax) return t('Enter a number from 1 to 10')
  if (!validConfirmation) return t('Check the webhook, event and timeout')

  return null
}

type FieldsProps = {
  templates: WorkflowTemplate[]
  loading: boolean
  failed: boolean
  onRetry: () => void
  templateId: string
  selected?: WorkflowTemplate
  name: string
  sessionId: string
  maxRuns: string
  disabled: boolean
  onTemplate: (id: string) => void
  onName: (value: string) => void
  onSession: (value: string) => void
  onMaxRuns: (value: string) => void
  confirmationTimeout?: number
  confirmation: ConfirmationFieldsValue
  onConfirmation: (value: ConfirmationFieldsValue) => void
  conversations: { sessionId: string; title: string }[]
}

function WorkflowFields(props: FieldsProps) {
  const { templates, loading, failed, onRetry, templateId, selected, disabled } = props

  return (
    <ModalBody className="flex flex-col gap-4 text-[12.5px]">
      {loading && (
        <p role="status" className="text-secondary">
          {t('Loading…')}
        </p>
      )}
      {failed && <LoadFailed message={t('Could not load the templates.')} onRetry={onRetry} />}
      {!loading && !failed && (
        <>
          <div className="space-y-1">
            <span className="block text-secondary">{t('Template')}</span>
            <AppSelect
              value={templateId}
              onValueChange={props.onTemplate}
              options={templates.map((template) => ({
                value: template.id,
                label: templateTitle(template),
              }))}
              ariaLabel={t('Template')}
              disabled={disabled || templates.length === 0}
            />
            <TemplatePreview template={selected} />
          </div>
          <label className="block space-y-1">
            <span className="block text-secondary">{t('Workflow name')}</span>
            <input
              className={`${fieldClass} h-9 w-full px-3`}
              maxLength={WORKFLOW_LIMITS.name}
              value={props.name}
              disabled={disabled}
              onChange={(event) => props.onName(event.target.value)}
            />
          </label>
          <div className="space-y-1">
            <span className="block text-secondary">{t('Bot conversation')}</span>
            <AppSelect
              value={props.sessionId}
              onValueChange={props.onSession}
              options={props.conversations.map((row) => ({
                value: row.sessionId,
                label: row.title || t('Untitled chat'),
              }))}
              placeholder={t('Choose a Bot')}
              ariaLabel={t('Bot conversation')}
              disabled={disabled || props.conversations.length === 0}
            />
            {props.conversations.length === 0 && (
              <p className="text-[12px] text-tertiary">
                {t('Open a Bot conversation in this project first.')}
              </p>
            )}
          </div>
          {props.confirmationTimeout !== undefined && (
            <ConfirmationFields
              value={props.confirmation}
              defaultTimeout={props.confirmationTimeout}
              disabled={disabled}
              onChange={props.onConfirmation}
            />
          )}
          <label className="block space-y-1">
            <span className="block text-secondary">{t('Maximum runs at once (1 to 10)')}</span>
            <input
              type="number"
              min={1}
              max={MAX_RUNS}
              step={1}
              inputMode="numeric"
              className={`${fieldClass} h-9 w-28`}
              value={props.maxRuns}
              disabled={disabled}
              onChange={(event) => props.onMaxRuns(event.target.value)}
            />
          </label>
        </>
      )}
    </ModalBody>
  )
}

/** The New workflow dialog: template, name, the Bot conversation that runs it and the run limit. */
export function NewWorkflowModal({
  teamId,
  userId,
  projectId,
  onClose,
}: {
  teamId: string
  userId: string
  projectId: string
  onClose: () => void
}) {
  const templatesQuery = useQuery(workflowTemplatesQuery(teamId, userId, projectId), queryClient)
  const sessions = useTeamConversations(teamId, true)
  const conversations = workflowConversations(sessions, projectId, userId)
  const templates = templatesQuery.data ?? []
  const [chosenId, setChosenId] = useState('')
  const [typedName, setTypedName] = useState<string | null>(null)
  const [sessionId, setSessionId] = useState('')
  const [maxRuns, setMaxRuns] = useState(String(DEFAULT_CONCURRENT_RUNS))
  const [confirmation, setConfirmation] = useState<ConfirmationFieldsValue>({
    triggerId: '',
    event: '',
    timeout: '',
  })
  const templateId = chosenId || templates[0]?.id || ''
  const selected = templates.find((template) => template.id === templateId)
  const name = typedName ?? (selected ? templateTitle(selected) : '')
  const validMax = isMaxRuns(maxRuns)
  const confirmationTimeout = selected?.stages.find(
    (stage) => stage.kind === 'confirmation_wait',
  )?.timeoutMinutes
  const confirmationSettings =
    confirmationTimeout === undefined
      ? undefined
      : {
          triggerId: confirmation.triggerId.trim(),
          event: confirmation.event.trim(),
          timeoutMinutes:
            confirmation.timeout === '' ? confirmationTimeout : Number(confirmation.timeout),
        }
  const validConfirmation =
    !confirmationSettings ||
    (isWorkflowId(confirmationSettings.triggerId) &&
      isConfirmationReference(confirmationSettings.event) &&
      Number.isInteger(confirmationSettings.timeoutMinutes) &&
      confirmationSettings.timeoutMinutes >= 1 &&
      confirmationSettings.timeoutMinutes <= WORKFLOW_LIMITS.timeoutMinutes)
  const create = useMutation(
    {
      mutationFn: () => {
        if (!selected || !validConfirmation) throw new Error('Invalid workflow draft')

        return createWorkflow(teamId, projectId, {
          name: name.trim(),
          sessionId,
          stages: workflowStagesFromTemplate(selected, confirmationSettings),
          maxConcurrentRuns: Number(maxRuns),
        })
      },
      onSuccess: async () => {
        await refreshWorkflows(teamId, userId, projectId)
        toast.success(t('Workflow created'))
        onClose()
      },
      onError: (error) => notifyWorkflowError(error, t('Could not create the workflow'), true),
    },
    queryClient,
  )
  const canCreate = Boolean(
    selected && name.trim() && sessionId && validMax && validConfirmation && !create.isPending,
  )
  const chooseTemplate = (id: string) => {
    setChosenId(id)
    setTypedName(null)
  }

  return (
    <Modal
      open
      onClose={create.isPending ? undefined : onClose}
      title={t('New workflow')}
      description={t('Choose a template, name it and pick the Bot conversation that runs it.')}
      width={520}
      closeOnBackdrop={false}
      footer={
        <ModalFooter status={formProblem(selected, name, sessionId, validMax, validConfirmation)}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={create.isPending}
            onClick={onClose}
          >
            {t('Cancel')}
          </Button>
          <Button type="button" size="sm" disabled={!canCreate} onClick={() => create.mutate()}>
            {create.isPending ? t('Creating…') : t('Create workflow')}
          </Button>
        </ModalFooter>
      }
    >
      <WorkflowFields
        templates={templates}
        loading={templatesQuery.isLoading}
        failed={templatesQuery.isError}
        onRetry={() => void templatesQuery.refetch()}
        templateId={templateId}
        selected={selected}
        name={name}
        sessionId={sessionId}
        maxRuns={maxRuns}
        disabled={create.isPending}
        onTemplate={chooseTemplate}
        onName={setTypedName}
        onSession={setSessionId}
        onMaxRuns={setMaxRuns}
        conversations={conversations}
        confirmationTimeout={confirmationTimeout}
        confirmation={confirmation}
        onConfirmation={setConfirmation}
      />
    </Modal>
  )
}

function TemplatePreview({ template }: { template?: WorkflowTemplate }) {
  if (!template) return null
  const description = templateDescription(template)

  return (
    <div className="space-y-1 pt-1">
      {description && <p className="text-secondary">{description}</p>}
      <p className="text-[12px] text-tertiary">{templateStageSummary(template)}</p>
    </div>
  )
}
