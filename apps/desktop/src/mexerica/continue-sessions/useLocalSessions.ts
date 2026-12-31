import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { queryKeys } from '../../lib/query/keys'

/** The newest Claude Code and Codex conversations on this computer, `limit` of each program. */
export function useLocalSessions(limit: number, enabled = true) {
  return useQuery({
    queryKey: queryKeys.localSessions(limit),
    queryFn: async () => {
      const lists = await Promise.all([
        api.listLocalAgentSessions('claude-code', limit),
        api.listLocalAgentSessions('codex', limit),
      ])

      return lists.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    },
    enabled: enabled && typeof window.api?.listLocalAgentSessions === 'function',
    networkMode: 'always',
    retry: false,
  })
}
