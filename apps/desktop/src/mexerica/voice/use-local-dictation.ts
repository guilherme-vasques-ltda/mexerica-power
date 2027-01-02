import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'

import { useLocalDictationOn } from './local-dictation'

import type { LocalDictationStatus } from '../../../shared/mexerica/voice/local-dictation'

export const LOCAL_DICTATION_KEY = ['mexerica', 'local-dictation']
const POLL_MS = 500

/**
 * Dictation on this computer, which no server has a say in. `shown` where this version of the app
 * has it, or while it is still turned on, so it can be turned off.
 */
export function useLocalDictation(account: string | null) {
  const on = useLocalDictationOn(account)
  const query = useQuery(
    {
      queryKey: LOCAL_DICTATION_KEY,
      queryFn: async (): Promise<LocalDictationStatus> =>
        (await window.api.mexericaLocalDictation?.()) ?? { state: 'off' },
      networkMode: 'always',
      retry: false,
      refetchInterval: ({ state }) => (state.data?.state === 'downloading' ? POLL_MS : false),
    },
    queryClient,
  )
  const status: LocalDictationStatus = query.data ?? { state: 'off' }

  return { on, status, shown: account !== null && (on || status.state !== 'off') }
}
