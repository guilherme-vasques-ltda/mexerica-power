import { autoCompactionPath, fetchAutoCompaction } from '../../shared/mexerica/auto-compaction'
import { call } from '../atlas/client'

import type { AutoCompactionPatch } from '../../shared/mexerica/auto-compaction'

export const autoCompactionChannels = {
  'mexerica:readAutoCompaction': (_event: unknown, teamId: string) =>
    fetchAutoCompaction(teamId, (path) => call('GET', path, undefined, { timeoutMs: 5000 })),
  'mexerica:saveAutoCompaction': (_event: unknown, teamId: string, patch: AutoCompactionPatch) =>
    call('PATCH', autoCompactionPath(teamId), patch, { retry: false }),
}
