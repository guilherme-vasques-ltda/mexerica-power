import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys.ts'
import { askHome, HomeError } from '../home/client.ts'

import { announcesGateReads, parseGateStatus, parseGateTest } from './readsGate.ts'

import type { AgentTriggerReadsGateInput } from '../../api/agent-trigger-types.ts'
import type { GateStatus, GateTestResult } from './readsGate.ts'

/**
 * Whether this team's server announces checks by reads (`gateReads: 1`). An old one (404) says no;
 * any other failure throws, so the last answer stays.
 */
export async function gateReadsSupported(teamId: string): Promise<boolean> {
  try {
    return announcesGateReads(await askHome(teamId, { kind: 'capabilities' }))
  } catch (error) {
    if (error instanceof HomeError && error.status === 404) return false
    throw error
  }
}

export const gateReadsSupportedQuery = (teamId: string) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'gate-reads', 'supported'] as const,
    queryFn: () => gateReadsSupported(teamId),
    enabled: Boolean(teamId),
    staleTime: 300_000,
    retry: false,
  })

export const peopleDatesQuery = (teamId: string, userId: string, enabled: boolean) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'gate-reads', 'people-dates', userId] as const,
    queryFn: async () =>
      ((await askHome(teamId, { kind: 'capabilities' })) as { gatePeopleDates?: unknown })
        ?.gatePeopleDates === 1,
    enabled,
    retry: false,
  })
export const gateStatusQuery = (teamId: string, triggerId: string, enabled: boolean) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'gate-reads', 'status', triggerId] as const,
    queryFn: async (): Promise<GateStatus | null> =>
      parseGateStatus(await askHome(teamId, { kind: 'gateReadsStatus', triggerId })),
    enabled,
    retry: false,
  })

export async function testGate(
  teamId: string,
  triggerId: string,
  gate: Omit<AgentTriggerReadsGateInput, 'ownerConsent'>,
): Promise<GateTestResult> {
  const result = parseGateTest(
    await askHome(teamId, { kind: 'gateReadsTest', triggerId, scheduledGate: gate }),
  )

  if (!result) throw new HomeError('Unexpected check answer', 0)

  return result
}
