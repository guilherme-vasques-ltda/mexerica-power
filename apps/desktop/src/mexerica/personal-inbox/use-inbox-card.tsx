import { Inbox } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { CatalogConnector } from '../../views/cloud/CatalogConnector'

import { inboxDescription, inboxTitle } from './card-copy'
import { useInboxReturn, usePersonalInbox } from './queries'

import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { BrowseCard } from '../composio/browse-card'

/** Where the card sits in the Connectors grid. */
const CATEGORY = 'messaging'
const KEY = 'mexerica-personal-inbox'

/** The personal Inbox card of Connectors; hidden while the server offers neither source. */
export function useInboxCard(teamId: string, matches: (words: string) => boolean) {
  const read = usePersonalInbox(teamId)
  const state = read.data ?? null
  const [open, setOpen] = useState(false)
  const offered = state?.sources.some((source) => source.available) === true
  const shown = offered && matches(`${inboxTitle()} Slack Asana ${inboxDescription()}`)

  useInboxReturn(teamId)

  return {
    teamId,
    read,
    state,
    open: open && offered,
    setOpen,
    inCategory: (category: string) => (shown && category === CATEGORY ? [state] : []),
  }
}

export type InboxCardState = ReturnType<typeof useInboxCard>

function summary({ accounts }: NonNullable<InboxCardState['state']>) {
  if (accounts.length === 0) return null

  return accounts.some((account) => account.status === 'reconnect')
    ? { text: t('Reconnect needed'), attention: true }
    : { text: t('Connected'), attention: false }
}

export function inboxCards(card: InboxCardState, category: string): BrowseCard[] {
  return card.inCategory(category).map((state) => {
    const open = () => card.setOpen(true)
    const connected = state && summary(state)

    return {
      key: KEY,
      name: inboxTitle(),
      source: 'native',
      connected: connected !== null,
      shared: false,
      node: (
        <CatalogConnector
          key={KEY}
          source="native"
          item={{
            key: KEY as AddIntegrationKey,
            name: inboxTitle(),
            description: inboxDescription(),
            haystack: '',
          }}
          installed={[]}
          connectedSummary={connected}
          logo={<Inbox aria-hidden size={20} />}
          onActivate={open}
          onAdd={open}
          onOpen={open}
        />
      ),
    }
  })
}
