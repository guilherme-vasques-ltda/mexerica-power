import { createElement, useMemo } from 'react'

import { connectionNameServices } from './connection-names'
import { ConnectionRename } from './ConnectionRename'
import { useConnectionNames } from './use-connection-names'

import type { ConnectionNameTarget } from './connection-names'
import type { ConnectionNameEntry } from './use-connection-names'
import type { ReactNode } from 'react'

/** Name, number and Rename for a member's own accounts of one personal service. */
export function usePersonalConnectionNames(
  teamId: string,
  service: string,
  accountIds: readonly string[],
  enabled: boolean,
):
  | {
      displayNames: { id: string; displayName: string }[]
      extraAction: (id: string) => ReactNode
    }
  | undefined {
  const targets = useMemo<ConnectionNameTarget[]>(
    () =>
      enabled ? connectionNameServices(service).map((s) => ({ kind: 'personal', service: s })) : [],
    [enabled, service],
  )
  const names = useConnectionNames(teamId, targets, accountIds)

  if (!names) return undefined

  return {
    displayNames: [...names.values()].map(({ id, displayName }) => ({ id, displayName })),
    extraAction: (id) => {
      const connection = names.get(id)

      return connection && createElement(ConnectionRename, { connection, teamId })
    },
  }
}

/** Team connections of one connector, from the shared space and the member's private space. */
export function useTeamConnectionNames(
  teamId: string,
  provider: string,
  connectionIds: readonly string[],
): Map<string, ConnectionNameEntry> | null {
  const targets = useMemo<ConnectionNameTarget[]>(
    () =>
      connectionNameServices(provider).flatMap((service) => [
        { kind: 'team', teamId, service, space: 'team' },
        { kind: 'team', teamId, service, space: 'mine' },
      ]),
    [teamId, provider],
  )

  return useConnectionNames(teamId, targets, connectionIds)
}

/** Team MCP servers; the names API is only open to administrators. */
export function useMcpConnectionNames(
  teamId: string,
  serverIds: readonly string[],
  enabled: boolean,
): Map<string, ConnectionNameEntry> | null {
  const targets = useMemo<ConnectionNameTarget[]>(
    () => (enabled ? [{ kind: 'mcp', teamId }] : []),
    [enabled, teamId],
  )

  return useConnectionNames(teamId, targets, serverIds)
}
