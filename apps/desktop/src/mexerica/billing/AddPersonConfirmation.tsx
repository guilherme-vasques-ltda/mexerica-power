import { Citrus, Lock } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { CARD } from '../../views/settings/BillingParts'

import { formatQuote } from './preview-format'

import type { BillingQuote } from './preview-types'

export function AddPersonConfirmation({
  quote,
  isAdmin,
  onCancel,
  onConfirm,
}: {
  quote: BillingQuote | null
  isAdmin: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <section className="flex flex-col gap-4" aria-labelledby="billing-add-person-title">
      <div>
        <h2
          id="billing-add-person-title"
          className="flex items-center gap-2 text-[22px] font-semibold text-main"
        >
          <Citrus size={16} className="text-primary" aria-hidden="true" />
          {t('Add a person')}
        </h2>
        <p className="mt-1 text-[13px] text-secondary">
          {t('This plan has no free space for another person.')}
        </p>
      </div>
      <section className={CARD} aria-label={t('Add a person')}>
        <p className="text-[13px] text-secondary">{t('Additional amount for one person')}</p>
        {quote ? (
          <output className="text-[20px] font-semibold text-main" aria-live="polite">
            {formatQuote(quote)}
          </output>
        ) : (
          <span role="status" className="text-[13px] text-tertiary">
            {t('Loading…')}
          </span>
        )}
      </section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!isAdmin && (
          <p className="flex items-center gap-2 text-[12px] text-tertiary">
            <Lock size={14} className="shrink-0" />
            {t('Only administrators can change the plan or add a person.')}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t('Cancel')}
          </Button>
          {isAdmin && (
            <Button type="button" disabled={!quote} onClick={onConfirm}>
              {t('Confirm adding a person')}
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
