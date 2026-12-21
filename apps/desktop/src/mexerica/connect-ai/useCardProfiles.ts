import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { runtimeInstancesQuery } from '../../lib/query/runtime'

import type { ConnectionRow } from './ConnectionList'
import type { ThisComputer } from '../../lib/agentName'
import type { LocalEngine } from '../engine/contract'

export function useCardProfiles(
  teamId: string | undefined,
  offer: LocalEngine | null | undefined,
  here: ThisComputer,
) {
  const profiles = offer?.profiles.filter((profile) => profile.primary) ?? []
  const runtimes = useQuery(
    {
      ...runtimeInstancesQuery(teamId ?? ''),
      enabled: Boolean(teamId && profiles.length),
      refetchInterval: 10_000,
    },
    queryClient,
  )
  const confirmed = profiles.filter(
    (profile) =>
      profile.ready &&
      !runtimes.isError &&
      runtimes.data?.some(
        (row) =>
          row.id === profile.runtimeId &&
          row.provider === 'mexerica-engine' &&
          row.status === 'active' &&
          !row.notReady &&
          !row.deletion &&
          row.local?.online &&
          row.local.signedIn &&
          !row.local.shared &&
          !row.local.box &&
          !row.local.probeError &&
          row.local.ownerUserId === here?.userId &&
          row.local.deviceId === here?.deviceId &&
          row.local.engine?.origin === 'embedded' &&
          row.local.engine.model &&
          row.local.engine.kind,
      ),
  )

  function eligibility(profile: LocalEngine['profiles'][number]): ConnectionRow['eligibility'] {
    if (!profile.ready) return 'unavailable'
    if (runtimes.isError) return 'error'
    if (runtimes.isPending) return 'loading'

    return confirmed.includes(profile) ? 'ready' : 'unavailable'
  }

  return { profiles, confirmed, pending: runtimes.isPending, eligibility }
}
