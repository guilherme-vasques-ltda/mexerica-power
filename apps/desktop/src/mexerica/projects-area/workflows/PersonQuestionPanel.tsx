import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { bergaKeys } from '../../berga/queries'
import { projectRequest } from '../project-bridge'

import { refreshWorkflows } from './queries'

import type {
  PersonQuestionCommand,
  QuestionField,
  QuestionRecipient,
} from '../../../../shared/mexerica/project-workflows/person-question'
import type { WorkflowRun } from './model'

function QuestionForm({
  recipient,
  disabled,
  submit,
}: {
  recipient: QuestionRecipient
  disabled: boolean
  submit: (question: string, field: QuestionField) => void
}) {
  const [question, setQuestion] = useState('')
  const [kind, setKind] = useState('number')
  const [unit, setUnit] = useState('')
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const options = [first.trim(), second.trim()]
  const valid =
    question.trim() &&
    (kind === 'number' ? unit.trim() : options.every(Boolean) && options[0] !== options[1])

  return (
    <form
      className="space-y-3 px-5 pb-5 pt-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid && !disabled)
          submit(
            question.trim(),
            kind === 'number' ? { kind, unit: unit.trim() } : { kind: 'choice', options },
          )
      }}
    >
      <fieldset disabled={disabled} className="space-y-3">
        <label className="block">
          {t('Ask your question')}
          <input
            className={`${fieldClass} mt-1 h-9 w-full px-3`}
            required
            maxLength={160}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
        </label>
        <AppSelect
          ariaLabel={t('Answer format')}
          value={kind}
          onValueChange={setKind}
          disabled={disabled}
          options={[
            { value: 'number', label: t('Number') },
            { value: 'choice', label: t('Options') },
          ]}
        />
        {kind === 'number' ? (
          <label className="block">
            {t('Unit')}
            <input
              className={`${fieldClass} mt-1 h-9 w-full px-3`}
              required
              maxLength={32}
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
            />
          </label>
        ) : (
          <fieldset className="space-y-2">
            <label className="block">
              {t('Option A')}
              <input
                className={`${fieldClass} mt-1 h-9 w-full px-3`}
                required
                maxLength={32}
                value={first}
                onChange={(event) => setFirst(event.target.value)}
              />
            </label>
            <label className="block">
              {t('Option B')}
              <input
                className={`${fieldClass} mt-1 h-9 w-full px-3`}
                required
                maxLength={32}
                value={second}
                onChange={(event) => setSecond(event.target.value)}
              />
            </label>
          </fieldset>
        )}
        <Button type="submit" disabled={!valid}>
          {t('Ask {name}', { name: recipient.name })}
        </Button>
      </fieldset>
    </form>
  )
}

export function PersonQuestionPanel({
  teamId,
  userId,
  run,
  busy,
}: {
  teamId: string
  userId: string
  run: WorkflowRun
  busy: boolean
}) {
  const { id: runId, projectId, personQuestion: view } = run
  const [editingVersion, setEditingVersion] = useState<number>()
  const refresh = () => refreshWorkflows(teamId, userId, projectId)
  const change = useMutation(
    {
      mutationFn: (command: PersonQuestionCommand) =>
        projectRequest(teamId, { kind: 'changeWorkflowQuestion', projectId, runId, command }),
      onSuccess: async () => {
        setEditingVersion(undefined)
        await Promise.all([
          refresh(),
          queryClient.invalidateQueries({ queryKey: bergaKeys.attention(teamId, userId) }),
        ])
      },
      onError: async (error: unknown, { action }: PersonQuestionCommand) => {
        toast.apiError(
          action === 'ask' ? t('Could not send the request') : t('Could not save your decision'),
          error,
          { fallback: t('Check your connection and try again.') },
        )
        await refresh()
      },
    },
    queryClient,
  )
  const disabled = busy || change.isPending

  if (!view) return null
  if (view.status === 'available') {
    const { version, recipient } = view
    const label = t('Ask {name}', { name: recipient.name })

    return (
      <>
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled}
          onClick={() => setEditingVersion(version)}
        >
          {label}
        </Button>
        {editingVersion === version && (
          <Modal
            open
            closeOnBackdrop={false}
            title={label}
            onClose={disabled ? undefined : () => setEditingVersion(undefined)}
          >
            <QuestionForm
              recipient={recipient}
              disabled={disabled}
              submit={(question, field) =>
                change.mutate({
                  action: 'ask',
                  version,
                  assigneeId: recipient.id,
                  joinedAt: recipient.joinedAt,
                  question,
                  field,
                })
              }
            />
          </Modal>
        )}
      </>
    )
  }

  return (
    <div className="space-y-2 text-[13px]">
      {'question' in view && view.question && <p className="break-words">{view.question}</p>}
      {view.status === 'answered' ? (
        <>
          <p role="status" className="break-words">
            {t('Answered: {answer}', { answer: view.answer })}
          </p>
          <Button
            size="sm"
            disabled={disabled}
            onClick={() => change.mutate({ action: 'continue', version: view.version })}
          >
            {t('Continue with this answer')}
          </Button>
        </>
      ) : (
        <p role="status" className="text-secondary">
          {view.status === 'unavailable'
            ? t('Answer unavailable. The run is still waiting.')
            : t('Waiting for a response')}
        </p>
      )}
    </div>
  )
}
