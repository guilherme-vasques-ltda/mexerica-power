import { useMemo } from 'react'

import { t } from '../../i18n'

import { cardName } from './cardName'
import { useConnectAiLinks } from './state'
import { usePiConnections } from './usePiConnections'

/** Runtime id to the name the pickers show, for what Connect your AI connected on this computer. */
export function useCardNames(): ReadonlyMap<string, string> {
  const links = useConnectAiLinks()
  const { runtimeId, connections } = usePiConnections()
  const own = connections.length ? runtimeId : null

  return useMemo(() => {
    const names = new Map(links.map((link) => [link.runtimeId, cardName(link.card)]))

    if (own) names.set(own, t('Access keys'))

    return names
  }, [links, own])
}
