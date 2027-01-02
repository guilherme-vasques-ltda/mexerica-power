import { useCallback, useContext, useEffect, useRef } from 'react'

import { t } from '../../i18n'
import { boxAccountsName } from '../box-accounts/copy'
import { inboxTitle } from '../personal-inbox/card-copy'
import { ConnectorHeaderContext } from '../../views/cloud/connector-header'

import type { CatalogGridState } from './use-catalog-grid'
import type { ConnectorHeader } from '../../views/cloud/connector-header'

/** The connector open as a page of Connectors: what the trail names and how it goes back. */
export type ConnectorPage = {
  key: string
  title: string
  back: () => void
  /** The page it was opened from, between Connectors and it in the trail. */
  parent?: { title: string; back: () => void }
}

/** The Mexerica connector whose detail is open, if any; it takes the place of the list. */
export function connectorPage(grid: CatalogGridState): ConnectorPage | null {
  const official = grid.official.detail

  if (official) {
    return { key: `official-${official.id}`, title: official.name, back: grid.official.closeDetail }
  }
  if (grid.detail && grid.todoist.open) {
    return {
      key: `plugins-${grid.detail.slug}`,
      title: t('Mexerica Plugins'),
      back: () => {
        grid.closeDetail()
        grid.todoist.setOpen(false)
      },
      parent: { title: 'Todoist', back: grid.closeDetail },
    }
  }
  if (grid.native) {
    return { key: `native-${grid.native.key}`, title: grid.native.name, back: grid.closeNative }
  }
  if (grid.detail) {
    return { key: `plugins-${grid.detail.slug}`, title: grid.detail.name, back: grid.closeDetail }
  }
  if (grid.otto.open) {
    return { key: 'otto', title: 'Otto', back: () => grid.otto.setOpen(false) }
  }
  if (grid.todoist.open) {
    return { key: 'todoist', title: 'Todoist', back: () => grid.todoist.setOpen(false) }
  }
  if (grid.inbox.open) {
    return { key: 'personal-inbox', title: inboxTitle(), back: () => grid.inbox.setOpen(false) }
  }
  if (grid.boxAccounts.open) {
    return {
      key: 'box-accounts',
      title: boxAccountsName(),
      back: () => grid.boxAccounts.setOpen(false),
    }
  }
  if (grid.mintlify.open) {
    return { key: 'mintlify', title: 'Mintlify', back: () => grid.mintlify.setOpen(false) }
  }
  if (grid.agendas.calendly) {
    return {
      key: 'calendly',
      title: 'Calendly',
      back: () => grid.agendas.setOpen(false),
      parent: { title: t('Calendars'), back: () => grid.agendas.setCalendly(false) },
    }
  }
  if (grid.agendas.open) {
    return { key: 'agendas', title: t('Calendars'), back: () => grid.agendas.setOpen(false) }
  }

  return null
}

/**
 * The page's header setter for the list: while a connector's page is open, the trail names it and
 * goes back to the list; the list's own header is kept and comes back when the page closes.
 */
export function useConnectorPageHeader(grid: CatalogGridState) {
  const setHeader = useContext(ConnectorHeaderContext)
  const page = connectorPage(grid)
  const open = useRef<ConnectorPage | null>(null)
  const list = useRef<ConnectorHeader | null>(null)
  const key = page?.key

  useEffect(() => {
    open.current = page
    setHeader?.(page ? { title: page.title, back: page.back, parent: page.parent } : list.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the page; its back is rebuilt each render
  }, [setHeader, key])

  return useCallback(
    (header: ConnectorHeader | null) => {
      list.current = header
      if (!open.current) setHeader?.(header)
    },
    [setHeader],
  )
}
