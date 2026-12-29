import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { CriterionSummary } from './CouncilDetails'
import { EvidenceNumber } from './CouncilEvidenceFields'
import { evidenceNumber } from './form-fields'
import { evidenceMissing } from './labels'
import { useCouncilWrite } from './queries'

import type {
  CouncilMissingEvidence,
  CouncilObservation,
  CouncilRequest,
} from '../../../../shared/mexerica/council'
import type { ReviewDialogProps } from './CouncilReviewDialog'

const reasons: CouncilMissingEvidence[] = ['missing', 'access_denied', 'stale', 'interrupted']

export function CouncilObservationDialog({ scope, request, onClose }: ReviewDialogProps) {
  const write = useCouncilWrite<CouncilRequest>(scope)
  const [reason, setReason] = useState('')
  const [units, setUnits] = useState('')
  const [unitRevenue, setUnitRevenue] = useState('')
  const [unitCost, setUnitCost] = useState('')
  const [reading, setReading] = useState('')
  const criterion = request.evidence?.criterion

  if (!criterion) return null

  const isThreshold = 'kind' in criterion
  const unitCount = evidenceNumber(units, true)
  const unitRevenueCents = evidenceNumber(unitRevenue, true)
  const unitCostCents = evidenceNumber(unitCost, true)
  const value = evidenceNumber(reading)
  const missing = reasons.find((item) => item === reason)
  let observation: CouncilObservation | undefined

  if (missing) observation = { reason: missing }
  else if (isThreshold && value !== undefined && Math.abs(value) <= 1e12) observation = { value }
  else if (
    !isThreshold &&
    unitCount !== undefined &&
    unitCount >= 0 &&
    unitCount <= 1e6 &&
    unitRevenueCents !== undefined &&
    unitRevenueCents >= 0 &&
    unitRevenueCents <= 1e9 &&
    unitCostCents !== undefined &&
    unitCostCents >= 0 &&
    unitCostCents <= 1e9
  )
    observation = { units: unitCount, unitRevenueCents, unitCostCents }

  return (
    <Modal
      open
      title={t('Record evidence')}
      description={t(
        'Enter values from the source you chose, or say why the check could not be completed.',
      )}
      onClose={write.isPending ? undefined : onClose}
      closeOnBackdrop={false}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-4 py-3">
          <Button size="sm" variant="ghost" disabled={write.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={!observation || write.isPending}
            onClick={() =>
              observation &&
              write.mutate(
                { action: 'evidence', id: request.id, version: request.version, observation },
                { onSuccess: onClose },
              )
            }
          >
            {t('Submit evidence')}
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 p-4 text-[13px]">
        <CriterionSummary criterion={criterion} />
        <AppSelect
          ariaLabel={t('Evidence')}
          value={reason}
          onValueChange={setReason}
          options={[
            { value: '', label: t('Enter a reading') },
            ...reasons.map((value) => ({ value, label: evidenceMissing(value) })),
          ]}
        />
        {!reason &&
          (isThreshold ? (
            <EvidenceNumber label={t('Reported reading')} value={reading} onChange={setReading} />
          ) : (
            <>
              <EvidenceNumber label={t('Units sold')} value={units} onChange={setUnits} integer />
              <EvidenceNumber
                label={t('Revenue per unit in cents')}
                value={unitRevenue}
                onChange={setUnitRevenue}
                integer
              />
              <EvidenceNumber
                label={t('Cost per unit in cents')}
                value={unitCost}
                onChange={setUnitCost}
                integer
              />
            </>
          ))}
      </div>
    </Modal>
  )
}
