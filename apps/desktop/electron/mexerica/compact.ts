import { callJson, teamQuery } from '../agent/http.ts'

import type { CompactionAnswer } from '../../shared/mexerica/compact.ts'

export const compactChannels = {
  // No timeout: the AI writes its summary meanwhile, and the server keeps the answer open.
  'agent:mexericaCompact': (_e: unknown, sessionId: string, teamId: string, renew?: string[]) =>
    callJson<CompactionAnswer>(
      'POST',
      `/agent/conversations/${encodeURIComponent(sessionId)}/compact${teamQuery(teamId)}`,
      renew ? { renew } : {},
    ),
}
