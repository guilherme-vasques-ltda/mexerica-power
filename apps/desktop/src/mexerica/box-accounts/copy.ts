import { t } from '../../i18n/index.ts'

import type { BoxAccountLimits, BoxAccountProvider } from '../../../shared/mexerica/box-accounts.ts'

export const boxAccountsName = () => t('Computer accounts')

export const boxAccountsDescription = () =>
  t(
    'Your team’s own accounts with computer providers. Bots create computers on them within the limits you set, and the account pays for them.',
  )

/** The provider as the person knows it; the server names it by its id. */
export const providerName = (id: string) => id.charAt(0).toUpperCase() + id.slice(1)

/** What the provider does with money that the limits have to hold back, if anything. */
export function costNoticeText(provider: BoxAccountProvider | undefined): string | null {
  return provider?.costNotice === 'auto_recharge'
    ? t(
        'This provider recharges the balance on its own when it runs low. These limits are the only brake on spending.',
      )
    : null
}

export function limitsText(limits: BoxAccountLimits): string[] {
  return [
    t('Up to {running} at once · {creates} new per day · turns off after {hours} h', {
      running: limits.maxRunning,
      creates: limits.createsPerDay,
      hours: limits.autoStopHours,
    }),
    limits.sizes.length === 0
      ? t('Any size')
      : t('Sizes: {sizes}', { sizes: limits.sizes.join(', ') }),
    ...(limits.usdPerDay === undefined
      ? []
      : [t('Up to US$ {usd} per day', { usd: limits.usdPerDay })]),
  ]
}

/** Why connecting, changing or removing an account failed, in the app's language. */
export function boxAccountErrorText(code: string | undefined): string | null {
  switch (code) {
    case 'box_account_key_rejected':
      return t('The provider did not accept this key. Copy it again and paste it here.')
    case 'box_provider_unavailable':
      return t('The provider did not answer. Try again in a moment.')
    case 'box_usd_cap_unsupported':
      return t('This provider does not report spending, so it cannot have a dollar cap.')
    case 'box_accounts_unavailable':
      return t('This server cannot keep keys yet. Ask whoever runs it.')
    case 'box_account_in_use':
      return t('Delete the computers on this account first.')
    case 'box_provider_unknown':
      return t('This server no longer offers this provider.')
    case 'forbidden':
      return t('Only an administrator can connect, change or remove an account.')
    case undefined:
    default:
      return null
  }
}
