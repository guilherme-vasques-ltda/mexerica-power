import { CalendarDays } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { CatalogConnector } from '../../views/cloud/CatalogConnector'
import { ownAccounts } from '../composio/browse-card'

import { useAgendas, useGoogleCalendarReturn } from './use-agendas'

import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { BrowseCard, WithAccounts } from '../composio/browse-card'

/** Where the Calendars card sits in the Connectors grid. */
const CATEGORY = 'meetings'

const description = () =>
  t('Your Google calendars, Calendly and calendars by link, for you and your Bots.')

/** The Calendars card of the Connectors grid; hidden on a server from before calendars. */
export function useAgendasCard(teamId: string, matches: (words: string) => boolean) {
  const read = useAgendas(teamId)
  const state = read.data ?? null
  const [open, setOpen] = useState(false)
  const [calendly, setCalendly] = useState(false)

  useGoogleCalendarReturn(teamId)
  const shown =
    state !== null && matches(`${t('Calendars')} Google Calendar Calendly ics ${description()}`)

  return {
    teamId,
    read,
    state,
    open: open && state !== null,
    setOpen: (next: boolean) => {
      setOpen(next)
      if (!next) setCalendly(false)
    },
    /** Calendly's own page, opened from the Calendars page. */
    calendly: open && calendly && state !== null,
    setCalendly,
    /** The card when it belongs to this category and the search matches it. */
    inCategory: (category: string) => (shown && category === CATEGORY ? [state] : []),
  }
}

export type AgendasCardState = ReturnType<typeof useAgendasCard>

function summary(state: NonNullable<AgendasCardState['state']>) {
  const count = state.accounts.length + state.feedList.length

  if (count === 0) return null
  if (state.accounts.some(({ status }) => status === 'reconnect')) {
    return { text: t('Reconnect needed'), attention: true }
  }

  return { text: t('Connected · calendars: {n}', { n: count }), attention: false }
}

/** The card in one category, with what the tabs and the sort read. */
export function agendasCards(
  card: AgendasCardState,
  category: string,
  withAccounts: WithAccounts = ownAccounts,
): BrowseCard[] {
  return card.inCategory(category).map((state) => {
    const own = summary(state)
    const openOwn = () => card.setOpen(true)
    const plugin = withAccounts('calendly', 'Calendly', own, openOwn)
    const { summary: connected, shared } = plugin
    /* Its own calendars open here; with none, a Calendly account through the catalog shows. */
    const open = own ? openOwn : plugin.open

    return {
      key: 'mexerica-agendas',
      name: t('Calendars'),
      source: 'native',
      connected: connected !== null,
      shared,
      node: (
        <CatalogConnector
          key="mexerica-agendas"
          item={{
            key: 'mexerica-agendas' as AddIntegrationKey,
            name: t('Calendars'),
            description: description(),
            haystack: '',
          }}
          installed={[]}
          connectedSummary={connected}
          logo={<CalendarDays aria-hidden className="h-5 w-5 text-main" strokeWidth={1.8} />}
          onActivate={open}
          onAdd={open}
          onOpen={open}
        />
      ),
    }
  })
}
