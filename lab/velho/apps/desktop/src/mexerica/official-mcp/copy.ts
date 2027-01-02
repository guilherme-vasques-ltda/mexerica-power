import { t } from '../../i18n/index.ts'

import type { OfficialMcpId, OfficialMcpProvider } from '../../../shared/mexerica/official-mcp.ts'
import type { OfficialMcpError } from '../../../shared/mexerica/official-mcp-errors.ts'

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
    case 'conty':
      return t('Creator campaigns. Needs a brand account with a subscription. Read only.')
    case 'himetrica':
      return t('Website traffic. Needs the Starter plan or higher. Read only.')
    case 'dinzo':
      return t('Spending and balances. Needs the Premium or Ultra plan. Read only.')
    case 'keepa':
      return t('Look up Amazon products and price history in Keepa. Read only.')
    case 'googlesheets':
      return t(
        'Reads cells and adds rows to your Google Sheets after you approve. Automations stay in Mexerica Plugins.',
      )
    case 'confluence':
      return t(
        'Searches, reads, creates and edits pages and comments in Confluence. What a Bot reads can show up in the channels it is in.',
      )
    case 'rankagents':
      return t('Reviews and rankings of AI tools. Read only.')
    case 'bling':
      return t('Products, stock, orders, invoices and bills in Bling. Read only.')
    case 'monid':
      return t('Tool catalog, prices and balance in Monid. Read only.')
    case 'clerk':
      return t('The applications in your Clerk workspace. Read only.')
    case 'neon':
      return t('Branches, databases and SQL in one Neon project. Bots can also make changes.')
    case 'trello':
      return t(
        'Boards, lists and cards in the Trello workspaces you choose. Your Bots can create and change them.',
      )
    case 'basecamp':
      return t('View projects and update to-dos.')
    case 'bitbucket':
      return t('View pull requests and add review to-dos.')
    case 'mailchimp':
      return t('View reports and draft campaigns without sending them.')
    case 'monday':
      return t('View boards and create items.')
    case 'granola':
      return t('Find meeting notes. Editing requires a paid plan.')
    case 'cal':
      return t('Check availability and book meetings.')
    case 'tally':
      return t('View and edit forms.')
    case 'beehiiv':
      return t('View publications and draft posts without sending them.')
    case 'treg':
      return t('Paid tools by the use, in Treg. Bots check prices and ask you before each charge.')
  }
}

/** What to choose on the provider's own page, for one that needs it. */
export const officialMcpStep = (id: OfficialMcpId): string | null =>
  id === 'neon' ? t("On Neon's page, choose “One project” and keep Branches selected.") : null

/** What the card says about the person's connection; null when there is none. */
export function officialMcpSummary(
  provider: Pick<OfficialMcpProvider, 'connection' | 'connections'>,
): { text: string; attention: boolean } | null {
  const accounts = provider.connections ?? (provider.connection ? [provider.connection] : [])

  if (accounts.length === 0) return null
  if (accounts.some(({ status }) => status === 'reconnect')) {
    return { text: t('Sign in again'), attention: true }
  }
  const bots = new Set(accounts.flatMap(({ botIds }) => botIds)).size
  const n = accounts.length

  if (n > 1) {
    return {
      text:
        bots === 0
          ? t('{n} accounts · no Bot allowed', { n })
          : t('{n} accounts · Bots allowed: {bots}', { n, bots }),
      attention: false,
    }
  }

  return {
    text:
      bots === 0
        ? t('Connected · no Bot allowed')
        : t('Connected · Bots allowed: {n}', { n: bots }),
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
    case 'one_project':
      return t(
        'Neon did not confirm access to one project only, so nothing was connected. Try again and choose “One project”.',
      )
    case 'unavailable':
      return t('Not available on this server yet')
    case 'too_many':
      return t('You can connect up to 10 accounts of each service.')
    case 'bots_changed':
      return t('Your list of Bots changed. Check it and confirm again.')
    case 'failed':
      return t('Try again in a moment.')
  }
}
