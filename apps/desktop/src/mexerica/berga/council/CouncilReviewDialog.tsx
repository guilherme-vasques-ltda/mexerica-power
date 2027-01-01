import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { CriterionSummary } from './CouncilDetails'
import { EvidenceNumber, EvidenceText } from './CouncilEvidenceFields'
import { CouncilBudgetText } from './CouncilPreviewDialog'
import { evidenceNumber } from './form-fields'
import { useCouncilWrite } from './queries'

import type {
  CouncilCriterion,
  CouncilRequest,
  CouncilScope,
} from '../../../../shared/mexerica/council'

export type ReviewDialogProps = {
  scope: CouncilScope
  request: CouncilRequest
  onClose: () => void
}

export function CouncilReviewDialog({ scope, request, onClose }: ReviewDialogProps) {
  const write = useCouncilWrite<CouncilRequest>(scope)
  const [type, setType] = useState('threshold')
  const margin = type === 'margin'
  const [question, setQuestion] = useState(request.result?.changeCondition.slice(0, 700) ?? '')
  const [source, setSource] = useState('')
  const [minimum, setMinimum] = useState('')
  const [metric, setMetric] = useState('')
  const [unit, setUnit] = useState('')
  const [operator, setOperator] = useState<'gte' | 'lte'>('gte')
  const [preview, setPreview] = useState<CouncilCriterion>()
  const target = evidenceNumber(minimum, margin)
  const complete =
    question.trim() &&
    source.trim() &&
    target !== undefined &&
    Math.abs(target) <= 1e12 &&
    (margin || Boolean(metric.trim() && unit.trim()))

  function review() {
    if (!complete) return
    const details = { question: question.trim(), source: source.trim() }

    setPreview(
      margin
        ? { ...details, minimumMarginCents: target }
        : {
            ...details,
            kind: 'threshold',
            metric: metric.trim(),
            unit: unit.trim(),
            operator,
            threshold: target,
          },
    )
  }

  return (
    <Modal
      open
      title={t('What would change the choice?')}
      description={t('Agree on the criterion and source before entering the result.')}
      onClose={write.isPending ? undefined : onClose}
      closeOnBackdrop={false}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-4 py-3">
          <Button size="sm" variant="ghost" disabled={write.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          {preview ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={write.isPending}
                onClick={() => setPreview(undefined)}
              >
                {t('Edit')}
              </Button>
              <Button
                size="sm"
                disabled={write.isPending}
                onClick={() =>
                  write.mutate(
                    {
                      action: 'review',
                      id: request.id,
                      version: request.version,
                      criterion: preview,
                    },
                    { onSuccess: onClose },
                  )
                }
              >
                {t('Confirm the comparison criterion')}
              </Button>
            </>
          ) : (
            <Button size="sm" disabled={!complete} onClick={review}>
              {t('Preview')}
            </Button>
          )}
        </div>
      }
    >
      <div className="grid gap-4 p-4 text-[13px]">
        {request.result?.objection && (
          <p className="whitespace-pre-wrap wrap-anywhere text-secondary">
            {request.result.objection}
          </p>
        )}
        <CouncilBudgetText budget={request.reviewBudget} />
        {preview ? (
          <CriterionSummary criterion={preview} />
        ) : (
          <>
            <EvidenceText
              label={t('Question')}
              value={question}
              onChange={setQuestion}
              maxLength={700}
            />
            <EvidenceText
              label={t('Reported source')}
              value={source}
              onChange={setSource}
              maxLength={300}
            />
            <label className="grid gap-1 font-medium">
              {t('Criterion')}
              <AppSelect
                ariaLabel={t('Criterion')}
                value={type}
                onValueChange={(value) => {
                  setType(value)
                  setMinimum('')
                }}
                options={[
                  { value: 'threshold', label: t('Measured threshold') },
                  { value: 'margin', label: t('Calculated sales margin') },
                ]}
              />
            </label>
            {!margin && (
              <>
                <EvidenceText
                  label={t('Measure')}
                  value={metric}
                  onChange={setMetric}
                  maxLength={200}
                />
                <EvidenceText
                  label={t('Unit of measure')}
                  value={unit}
                  onChange={setUnit}
                  maxLength={40}
                />
                <label className="grid gap-1 font-medium">
                  {t('Comparison')}
                  <AppSelect
                    ariaLabel={t('Comparison')}
                    value={operator}
                    onValueChange={(value) => {
                      if (value === 'gte' || value === 'lte') setOperator(value)
                    }}
                    options={[
                      { value: 'gte', label: t('At least') },
                      { value: 'lte', label: t('At most') },
                    ]}
                  />
                </label>
              </>
            )}
            <EvidenceNumber
              label={margin ? t('Minimum margin in cents') : t('Threshold')}
              value={minimum}
              onChange={setMinimum}
              integer={margin}
            />
          </>
        )}
      </div>
    </Modal>
  )
}
