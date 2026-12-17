import { t } from '../../i18n/index.ts'

type Account = { label: string; attention: boolean; shared?: boolean }

/** What a connected service's card says: one account by name and who uses it, several by count. */
export function catalogCardState(accounts: readonly Account[]): {
  summary: { text: string; attention: boolean } | null
  action: string
} {
  if (accounts.length === 0) return { summary: null, action: t('Connect') }
  const needing = accounts.filter(({ attention }) => attention).length
  const text =
    accounts.length === 1
      ? `${needing ? t('Reconnect required') : accounts[0].shared ? t('Shared with the team') : t('Only me')} · ${accounts[0].label}`
      : needing
        ? t('{n} of {total} connections need attention', { n: needing, total: accounts.length })
        : t('{n} connections', { n: accounts.length })

  return {
    summary: { text, attention: needing > 0 },
    action: needing
      ? t('Reconnect')
      : accounts.some(({ shared }) => !shared)
        ? t('Manage')
        : t('Connect'),
  }
}

export const CATALOG_GRID = 'grid grid-cols-1 gap-3 @md:grid-cols-2 @xl:grid-cols-3'

export const accountsLines = (
  rows: readonly { displayName: string; status: string }[],
  shared = false,
) =>
  rows.map(({ displayName, status }) => ({
    label: displayName,
    attention: status === 'needs_reconnect',
    ...(shared ? { shared } : {}),
  }))

/** A steady colour per service name, so services without a logo still tell apart at a glance. */
export function initialHue(name: string) {
  let hash = 0

  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360

  return hash
}
