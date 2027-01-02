import { t } from '../../i18n'

/** Stands where the Vault would, in the browser: it cannot encrypt. */
export function VaultInApp() {
  return <p className="text-[13px] text-secondary">{t('The Vault opens in the computer app.')}</p>
}
