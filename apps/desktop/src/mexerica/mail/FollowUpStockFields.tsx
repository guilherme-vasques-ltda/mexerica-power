import {
  localDateTime,
  localInstants,
} from '../../../../../packages/notice-rule/src/local-date-time.ts'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { FollowUpStockRecord } from './FollowUpStockRecord'

import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'
import type { StockFields } from './follow-up-stock-terms'

export function FollowUpStockFields({
  scope,
  current,
  zone,
  fields,
  record,
  busy,
  openedAt,
  onChange,
  onRecord,
}: {
  scope: MailScope
  current?: FollowUpCard
  zone: string
  fields: StockFields | null | undefined
  record: boolean
  busy: boolean
  openedAt: number
  onChange: (value: StockFields | null) => void
  onRecord: (value: boolean) => void
}) {
  const persisted = current?.stockCondition
  const values =
    fields === undefined && persisted
      ? {
          item: persisted.item,
          variant: persisted.variant,
          minimum: String(persisted.minimum),
          until: localDateTime(new Date(persisted.expiresAt), zone),
          exact: persisted.expiresAt,
        }
      : fields
  const choices = values ? localInstants(values.until, zone) : []

  return (
    <fieldset className="space-y-2">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={Boolean(values)}
          disabled={busy || record}
          onCheckedChange={(checked) =>
            onChange(
              checked
                ? {
                    item: '',
                    variant: '',
                    minimum: '1',
                    until: '',
                  }
                : null,
            )
          }
        />
        {t('Track stock for this request')}
      </label>
      {values && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            {t('Item code')}
            <input
              className={`${fieldClass} h-9`}
              maxLength={80}
              value={values.item}
              disabled={busy || record}
              onChange={(event) => onChange({ ...values, item: event.target.value })}
            />
          </label>
          <label className="space-y-1 text-sm">
            {t('Exact variant')}
            <input
              className={`${fieldClass} h-9`}
              maxLength={80}
              value={values.variant}
              disabled={busy || record}
              onChange={(event) => onChange({ ...values, variant: event.target.value })}
            />
          </label>
          <label className="space-y-1 text-sm">
            {t('Minimum quantity')}
            <input
              className={`${fieldClass} h-9`}
              type="number"
              min="1"
              max="1000000"
              step="1"
              value={values.minimum}
              disabled={busy || record}
              onChange={(event) => onChange({ ...values, minimum: event.target.value })}
            />
          </label>
          <label className="space-y-1 text-sm">
            {t('Track until')}
            <input
              className={`${fieldClass} h-9`}
              type="datetime-local"
              value={values.until}
              disabled={busy || record}
              onChange={(event) =>
                onChange({ ...values, until: event.target.value, exact: undefined })
              }
            />
          </label>
          {choices.length > 1 && (
            <AppSelect
              ariaLabel={t('Choose the exact time')}
              value={values.exact ?? ''}
              disabled={busy || record}
              options={choices.map((value) => ({ value, label: <bdi>{value}</bdi> }))}
              onValueChange={(exact) => onChange({ ...values, exact })}
            />
          )}
        </div>
      )}
      {current &&
        persisted &&
        fields === undefined &&
        Date.parse(persisted.expiresAt) > openedAt &&
        (record ? (
          <FollowUpStockRecord
            scope={scope}
            card={current}
            sourceId={persisted.sourceId}
            close={() => onRecord(false)}
          />
        ) : (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => onRecord(true)}>
            {t('Record stock')}
          </Button>
        ))}
    </fieldset>
  )
}
