import { useQuery } from '@tanstack/react-query'

import { NOW, queryClient } from '../../lib/query/client'

import { capabilityPollMs } from '../capability-pace'
import { parseSnapshot } from './contract'

import type { PeopleCommand, PeopleOperation, PeopleRequest, PeopleScope } from './contract'

/** A refusal from the server or the bridge; `status` 0 means no answer arrived. */
export class PeopleError extends Error {
  readonly status: number
  readonly code?: string

  constructor(status: number, code?: string) {
    super(code ?? `people request failed (${String(status)})`)
    this.name = 'PeopleError'
    this.status = status
    this.code = code
  }
}

export function peopleScope(teamId: string, userId: string): PeopleScope {
  return { teamId, userId, server: window.api?.apiUrlSync?.() ?? '' }
}

/**
 * Writing is allowed only while this window's last checks of access and of the snapshot for this
 * server, team and person both succeeded. Offline, refused or not yet checked, a write stops here
 * without reaching the server; it goes through again once a check succeeds.
 */
export function writable(scope: PeopleScope): boolean {
  const access = queryClient.getQueryState(peopleKeys.capability(scope))
  const data = queryClient.getQueryState(peopleKeys.snapshot(scope))

  return access?.status === 'success' && access.data != null && data?.status === 'success'
}

/**
 * When this window's last checks are not both green (a refetch still out, a page opened
 * again, a session renewed), ask the server again before refusing. A refusal or an
 * unanswered check still stops the write here.
 */
async function confirmWritable(scope: PeopleScope): Promise<boolean> {
  if (writable(scope)) return true
  try {
    const access = await queryClient.fetchQuery({ ...peopleCapabilityQuery(scope), ...NOW })

    if (access == null) return false
    await queryClient.fetchQuery({ ...peopleSnapshotQuery(scope), ...NOW })
  } catch {
    return false
  }

  return writable(scope)
}

export async function peopleCall(scope: PeopleScope, request: PeopleRequest): Promise<unknown> {
  if (request.kind === 'apply' && !(await confirmWritable(scope)))
    throw new PeopleError(423, 'personal_people_blocked')
  if (!scope.server || !scope.userId || !scope.teamId || !window.api?.mexericaPersonalPeople)
    throw new PeopleError(404)
  let reply

  try {
    reply = await window.api.mexericaPersonalPeople(scope, request)
  } catch {
    throw new PeopleError(0)
  }
  if (!reply.ok) throw new PeopleError(reply.status, reply.code)

  return reply.value
}

/** Every read is keyed by server, team and person, so an answer never lands on another owner. */
export const peopleKeys = {
  all: ({ server, teamId, userId }: PeopleScope) =>
    ['mexerica-personal-people', server, teamId, userId] as const,
  capability: (scope: PeopleScope) => [...peopleKeys.all(scope), 'capability'] as const,
  snapshot: (scope: PeopleScope) => [...peopleKeys.all(scope), 'snapshot'] as const,
}

/**
 * `extras`: the server keeps a contact; an older one would refuse it. `history`: it keeps a
 * contact's dated history (`personLog`).
 */
export function capability(
  value: unknown,
): { teamName?: string; extras: boolean; history: boolean } | null {
  if (!value || typeof value !== 'object') return null
  const flags = value as {
    personalPeople?: unknown
    version?: unknown
    teamName?: unknown
    personExtras?: unknown
    personLog?: unknown
  }

  if (flags.personalPeople !== true || flags.version !== 1) return null

  return {
    teamName: typeof flags.teamName === 'string' ? flags.teamName : undefined,
    extras: typeof flags.personExtras === 'number' && flags.personExtras >= 1,
    history: typeof flags.personLog === 'number' && flags.personLog >= 1,
  }
}

export const peopleCapabilityQuery = (scope: PeopleScope) => ({
  queryKey: peopleKeys.capability(scope),
  queryFn: async () => {
    try {
      return capability(await peopleCall(scope, { kind: 'capability' }))
    } catch (error) {
      if (error instanceof PeopleError && error.status >= 401 && error.status <= 404) return null
      throw error
    }
  },
  enabled: Boolean(scope.server && scope.teamId && scope.userId),
  staleTime: 0,
  gcTime: 0,
  refetchInterval: capabilityPollMs,
  retry: false,
})

export function usePersonalPeopleEnabled(teamId: string, userId: string): boolean {
  return useQuery(peopleCapabilityQuery(peopleScope(teamId, userId)), queryClient).data != null
}

export const peopleSnapshotQuery = (scope: PeopleScope) => ({
  queryKey: peopleKeys.snapshot(scope),
  queryFn: async () => {
    const snapshot = parseSnapshot(await peopleCall(scope, { kind: 'snapshot' }))

    if (!snapshot) throw new PeopleError(0)

    return snapshot
  },
  gcTime: 0,
  refetchInterval: 30_000,
})

export function newOperation(command: PeopleCommand): PeopleOperation {
  return { ...command, opId: `${String(Date.now())}-${crypto.randomUUID()}` }
}
