import { useEffect, useState } from 'react'

import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'

import type { FollowedConfirmation } from '../projects-area/workflows/model'

/** States that need the person again: they open a card that was collapsed before them. */
export const needsAttention = new Set<FollowedConfirmation['status']>(['expired', 'needs_review'])

/**
 * The choice to keep one run's card on a line, kept per account on this computer. What is stored is
 * the state it was chosen under; empty means open.
 */
export function useCollapsed(runId: string, status: FollowedConfirmation['status']) {
  const key = `mexerica.followConfirmation.collapsed.${runId}`
  const [chosen, setChosen] = useState(() => readAccountStorage(key) ?? '')

  // Follows the state while collapsed, so that lapsing again opens it again.
  if (chosen !== '' && chosen !== status) setChosen(needsAttention.has(status) ? '' : status)
  const collapsed = chosen !== ''

  useEffect(() => {
    if ((readAccountStorage(key) ?? '') !== chosen) writeAccountStorage(key, chosen)
  }, [key, chosen])

  return { collapsed, toggle: () => setChosen(collapsed ? '' : status) }
}
