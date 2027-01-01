import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { dropUnsavedText, readUnsavedText } from '../unsaved-text/kept.ts'
import { useKeepsUnsaved } from '../unsaved-text/useKeepsUnsaved.ts'

import {
  confirmDecision,
  decisionKey,
  decisionRefused,
  previewDecision,
  refreshProjectWiki,
} from './decision-queries'
import { DecisionFields, DecisionInput } from './DecisionFields'
import { DecisionReview } from './DecisionReview'

import type { DecisionScope } from './decision-queries'
import type {
  DecisionOperation,
  DecisionPreview,
  DecisionProposal,
  DecisionRevision,
} from '../../../shared/mexerica/project-decisions'

type Preview = Extract<DecisionPreview, { status: 'preview' }>
type Edit = Extract<DecisionProposal, { action: 'edit' }>
type KeptDecision = {
  opened?: DecisionRevision
  typed: {
    subject: string
    summary: string
    responsible: string
    reason: string
    operations: DecisionOperation[]
  }
}
type Props = {
  scope: DecisionScope
  decisionId?: string
  current?: DecisionRevision
  restoreVersion?: number
  initialSubject?: string
  onClose: () => void
  onSaved?: (id: string) => void
}

export function DecisionEditor({
  scope,
  decisionId,
  current,
  restoreVersion,
  initialSubject,
  onClose: leave,
  onSaved,
}: Props) {
  const key = JSON.stringify([
    'decision',
    scope.teamId,
    scope.userId,
    scope.projectId,
    decisionId ?? null,
    restoreVersion ?? null,
  ])
  const [kept] = useState(() => readUnsavedText(key) as KeptDecision | undefined)
  // What was on screen when it opened: a newer version read meanwhile is compared in the preview.
  const [opened] = useState(kept ? kept.opened : current)
  const old = opened?.decision
  const [start] = useState({
    subject: old?.subject ?? initialSubject ?? '',
    summary: old?.summary ?? '',
    responsible: old?.responsible ?? '',
    reason: '',
    operations: [] as DecisionOperation[],
  })
  const [subject, setSubject] = useState(kept?.typed.subject ?? start.subject)
  const [summary, setSummary] = useState(kept?.typed.summary ?? start.summary)
  const [responsible, setResponsible] = useState(kept?.typed.responsible ?? start.responsible)
  const [reason, setReason] = useState(kept?.typed.reason ?? start.reason)
  const [operations, setOperations] = useState(kept?.typed.operations ?? start.operations)
  const typed = { subject, summary, responsible, reason, operations }

  useKeepsUnsaved(key, JSON.stringify(typed) === JSON.stringify(start) ? null : { opened, typed })
  const onClose = () => {
    dropUnsavedText(key)
    leave()
  }
  const [review, setReview] = useState<{ result: Preview; proposal: DecisionProposal }>()
  const [renewed, setRenewed] = useState(false)
  const save = useMutation(
    {
      mutationFn: ({ proposal, receipt }: { proposal: DecisionProposal; receipt?: string }) =>
        receipt ? confirmDecision(scope, proposal, receipt) : previewDecision(scope, proposal),
      onSuccess: async (result, { proposal, receipt }) => {
        if (result.status === 'preview') {
          setRenewed(Boolean(receipt))
          setReview({ result, proposal })

          return
        }
        await refreshProjectWiki(scope)
        if (result.status === 'unchanged') toast.info(t('This decision is already current.'))
        onSaved?.(result.id)
        onClose()
      },
      onError: async (error: unknown) => {
        if (decisionRefused(error)) {
          onClose()
          await queryClient.invalidateQueries({ queryKey: decisionKey(scope) })
        }
        setReview(undefined)
        toast.apiError(t('Could not save the decision'), error, {
          fallback: t('Check your connection and try again.'),
        })
      },
    },
    queryClient,
  )

  const clean = (value: string, prior = '') =>
    value.trim() && value.trim() !== prior ? value.trim() : undefined
  const summaryChange = clean(summary, old?.summary)
  const responsibleChange = clean(responsible, old?.responsible)
  const edit: Edit = {
    action: 'edit',
    subject: subject.trim(),
    reason: reason.trim(),
    decisionId,
    conditions: operations,
    ...(summaryChange ? { summary: summaryChange } : {}),
    ...(responsibleChange ? { responsible: { action: 'set', value: responsibleChange } } : {}),
  }
  const title = restoreVersion
    ? t('Restore version')
    : decisionId
      ? t('Edit decision')
      : t('New decision')
  const proposal: DecisionProposal =
    restoreVersion && decisionId
      ? {
          action: 'restore',
          subject: edit.subject,
          reason: edit.reason,
          decisionId,
          restoreVersion,
        }
      : edit

  const replaced = current?.version !== opened?.version && !save.isPending

  const canPreview =
    Boolean(proposal.subject && proposal.reason) &&
    !operations.some(
      (item) =>
        item.action === 'set' && item.condition.kind === 'text' && !item.condition.value.trim(),
    )

  return (
    <Modal
      title={title}
      open
      onClose={save.isPending ? undefined : onClose}
      closeOnBackdrop={false}
      width={620}
      scrollResetKey={review ? 'preview' : 'edit'}
      footer={
        <ModalFooter>
          {review && (
            <Button
              variant="secondary"
              disabled={save.isPending}
              onClick={() => setReview(undefined)}
            >
              {t('Back')}
            </Button>
          )}
          <Button
            disabled={save.isPending || (!review && !canPreview)}
            onClick={() =>
              review
                ? save.mutate({ proposal: review.proposal, receipt: review.result.receipt })
                : save.mutate({ proposal })
            }
          >
            {review ? t('Confirm decision') : t('Preview')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-3">
        {replaced && (
          <p role="status" className="text-warning">
            {t('This decision was replaced.')}
          </p>
        )}
        {review ? (
          <DecisionReview
            scope={scope}
            preview={review.result}
            proposal={review.proposal}
            renewed={renewed}
            busy={save.isPending}
            onPreview={(change) => save.mutate({ proposal: change })}
          />
        ) : (
          <>
            {!old && (
              <DecisionInput
                label={t('Subject')}
                value={subject}
                onChange={setSubject}
                limit={100}
              />
            )}
            {old && <p className="font-semibold">{old.subject}</p>}
            {!restoreVersion && (
              <>
                <DecisionInput
                  label={t('Summary')}
                  value={summary}
                  onChange={setSummary}
                  limit={500}
                />
                <DecisionInput
                  label={t('Responsible')}
                  value={responsible}
                  onChange={setResponsible}
                  limit={100}
                />
                <DecisionFields before={opened} operations={operations} onChange={setOperations} />
              </>
            )}
            <DecisionInput label={t('Reason')} value={reason} onChange={setReason} limit={300} />
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
