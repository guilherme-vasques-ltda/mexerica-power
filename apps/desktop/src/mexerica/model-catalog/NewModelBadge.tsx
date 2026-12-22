import { t } from '../../i18n'

/** Beside a model first seen in the public lists less than 14 days ago. */
export function NewModelBadge() {
  return (
    <span className="shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-secondary">
      {t('New')}
    </span>
  )
}
