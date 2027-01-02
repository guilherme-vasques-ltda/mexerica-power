import { useState } from 'react'

import { t } from '../../i18n'
import { CatalogConnector } from '../../views/cloud/CatalogConnector'
import { ownAccounts } from '../composio/browse-card'

import { todoistOffered } from './access'
import { todoistDescription } from './copy'
import { TodoistMark } from './TodoistLogo'
import { useTodoist, useTodoistReturn } from './use-todoist'

import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { BrowseCard, WithAccounts } from '../composio/browse-card'
import type { TodoistState } from '../../../shared/mexerica/todoist'

/** Where the Todoist card sits in the Connectors grid. */
const CATEGORY = 'project-management'

/** The Todoist card of the Connectors grid; hidden on a server that does not offer it. */
export function useTodoistCard(teamId: string, matches: (words: string) => boolean) {
  const read = useTodoist(teamId)
  const state = read.data ?? null
  const [open, setOpen] = useState(false)
  const offered = todoistOffered(state)
  const shown = offered && matches(`Todoist ${todoistDescription()}`)

  useTodoistReturn(teamId)

  return {
    teamId,
    read,
    state,
    /** Whether this server offers Todoist natively, so Mexerica Plugins' card of it hides. */
    offered,
    open: open && offered,
    setOpen,
    shown,
    inCategory: (category: string) => (shown && category === CATEGORY ? [state] : []),
  }
}

export type TodoistCardState = ReturnType<typeof useTodoistCard>

type Summary = { text: string; attention: boolean } | null

function summary({ bots, sync }: TodoistState): Summary {
  if (!bots && !sync.account) return null
  if (sync.link?.conflicts.length) return { text: t('Choose which version stays'), attention: true }
  const reconnect = [bots, sync.account].some((account) => account?.status === 'reconnect')

  return reconnect
    ? { text: t('Reconnect needed'), attention: true }
    : { text: t('Connected'), attention: false }
}

/** The card, which also stands for the accounts connected through Mexerica Plugins. */
export function todoistCards(
  card: TodoistCardState,
  category: string,
  withAccounts: WithAccounts = ownAccounts,
): BrowseCard[] {
  return card.inCategory(category).map((state) => {
    const open = () => card.setOpen(true)
    const { summary: connected, shared } = withAccounts('todoist', 'Todoist', summary(state), open)

    return {
      key: 'mexerica-todoist',
      name: 'Todoist',
      source: 'native',
      connected: connected !== null,
      shared,
      node: (
        <CatalogConnector
          key="mexerica-todoist"
          item={{
            key: 'mexerica-todoist' as AddIntegrationKey,
            name: 'Todoist',
            description: todoistDescription(),
            haystack: '',
          }}
          installed={[]}
          connectedSummary={connected}
          logo={<TodoistMark size={20} />}
          onActivate={open}
          onAdd={open}
          onOpen={open}
        />
      ),
    }
  })
}
