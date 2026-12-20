import { t } from '../../i18n'

/** Stands in for key caps on a row that only the send menu offers, such as Send now. */
export function SendMenuOnly() {
  return <span className="text-[11px] text-tertiary">{t('In the send menu')}</span>
}
