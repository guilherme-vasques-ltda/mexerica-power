import { useMemo, useSyncExternalStore } from 'react'

import {
  composerDraftRevision,
  composerTextDraftKeys,
  subscribeComposerDrafts,
} from './composerDrafts'

export function useComposerTextDraftKeys(userId: string | undefined, teamId: string) {
  const revision = useSyncExternalStore(
    subscribeComposerDrafts,
    composerDraftRevision,
    composerDraftRevision,
  )

  return useMemo(
    () => composerTextDraftKeys(userId, teamId),
    // Local writes and external storage events both invalidate the index.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, teamId, revision],
  )
}
