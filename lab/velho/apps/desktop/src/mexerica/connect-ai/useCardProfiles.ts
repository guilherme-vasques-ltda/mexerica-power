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
          row.local.ownerUserId === here?.userId &&
          row.local.deviceId === here?.deviceId &&
          row.local.engine?.origin === 'embedded',
      ),
  )

  function eligibility(profile: LocalEngine['profiles'][number]): ConnectionRow['eligibility'] {
    if (!profile.ready) return 'unavailable'
    if (runtimes.isError) return 'error'
    if (runtimes.isPending) return 'loading'

    const local = runtimes.data?.find((row) => row.id === profile.runtimeId)?.local

    return confirmed.includes(profile) &&
      !local?.shared &&
      !local?.box &&
      !local?.probeError &&
      local?.engine?.model &&
      local.engine.kind
      ? 'ready'
      : 'unavailable'
  }

  return { profiles, confirmed, pending: runtimes.isPending, eligibility }
}
