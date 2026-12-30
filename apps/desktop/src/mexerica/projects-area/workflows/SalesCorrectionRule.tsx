import { t } from '../../../i18n'

export function SalesCorrectionRule() {
  return (
    <p className="text-[12px] text-secondary">
      <code dir="ltr">produto,quantidade</code>{' '}
      {t(
        'Only CSV with the product and quantity columns, no quotes, and up to 400 characters is accepted.',
      )}
    </p>
  )
}
