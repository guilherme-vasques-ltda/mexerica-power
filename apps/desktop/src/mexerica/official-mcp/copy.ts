import { t } from '../../i18n/index.ts'

import type {
  OfficialMcpError,
  OfficialMcpId,
  OfficialMcpProvider,
} from '../../../shared/mexerica/official-mcp.ts'

/** The card's line, in the app's language. */
export function officialMcpDescription(id: OfficialMcpId): string {
  switch (id) {
    case 'titanos':
      return t(
        'Ads, product research, Amazon, Mercado Livre, Shopee and the Titanos ERP. Read only.',
      )
    case 'otto':
      return t('Content and drafts from Otto Doti. Read only.')
    case 'visor':
      return t('Your accounts, cards, spending and budgets through Open Finance. Read only.')
    case 'higgsfield':
      return t('Your projects and image and video generations on Higgsfield. Read only.')
    case 'helium10':
      return t('Amazon keywords, products, competitors and profits on Helium 10. Read only.')
    case 'junglescout':
      return t('Amazon categories, brands, sales and keywords on Jungle Scout. Read only.')
  }
}

/** What the card says about the person's connection; null when there is none. */
export function officialMcpSummary(
  provider: Pick<OfficialMcpProvider, 'connection'>,
): { text: string; attention: boolean } | null {
  const connection = provider.connection

  if (!connection) return null
  if (connection.status === 'reconnect') return { text: t('Sign in again'), attention: true }

  return {
    text:
      connection.botIds.length === 0
        ? t('Connected · no Bot allowed')
        : t('Connected · Bots allowed: {n}', { n: connection.botIds.length }),
    attention: false,
  }
}

/** Why a sign-in did not finish, in the app's language. */
export function officialMcpErrorText(reason: OfficialMcpError): string {
  switch (reason) {
    case 'cancelled':
      return t('The sign-in was cancelled.')
    case 'expired':
      return t('This sign-in expired or was started elsewhere. Start it again.')
    case 'broad_consent':
      return t('Accept the broad permission before signing in.')
    case 'unavailable':
      return t('Not available on this server yet')
    case 'failed':
      return t('Try again in a moment.')
  }
}
