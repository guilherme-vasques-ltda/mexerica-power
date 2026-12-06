import {
  parseShareRequests,
  parseTeamConnection,
  parseTeamConnections,
  teamUnavailable,
} from '../../src/mexerica/composio/team-contract.ts'
import { call } from '../atlas/client.ts'

import { githubAppReady } from './github-app-ready.ts'

const teamPath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/composio-connections/team`
const write = { retry: false, noRedirect: true } as const

async function unlessUnavailable<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read()
  } catch (err) {
    if (teamUnavailable(err)) return fallback
    throw err
  }
}

/** Team connections (MEP-96): all of them for an administrator, the ones that list a member. */
export function listTeamConnections(teamId: string) {
  return unlessUnavailable(
    async () => parseTeamConnections(await call('GET', teamPath(teamId))),
    null,
  )
}

/** Saved against the revision the screen read; a list changed since is refused (409). */
export async function setTeamConnectionMembers(
  teamId: string,
  id: string,
  memberAllowList: string[],
  listRevision: number,
) {
  return parseTeamConnection(
    await call(
      'PATCH',
      `${teamPath(teamId)}/${encodeURIComponent(id)}/members`,
      { memberAllowList, listRevision },
      write,
    ),
  )
}

export async function removeTeamConnection(teamId: string, id: string): Promise<void> {
  await call('DELETE', `${teamPath(teamId)}/${encodeURIComponent(id)}`, undefined, write)
}

export function listShareRequests(teamId: string) {
  return unlessUnavailable(
    async () => parseShareRequests(await call('GET', `${teamPath(teamId)}/requests`)),
    null,
  )
}

export async function requestShare(teamId: string, id: string): Promise<void> {
  await call('POST', `${teamPath(teamId)}/requests`, { id }, write)
}

export async function approveShare(
  teamId: string,
  connectionId: string,
  revision: number,
  name?: string,
): Promise<void> {
  await call(
    'POST',
    `${teamPath(teamId)}/requests/${encodeURIComponent(connectionId)}/approve`,
    name === undefined ? { revision } : { revision, name },
    write,
  )
}

/** An administrator refuses a request, or its owner withdraws it. */
export async function declineShare(teamId: string, connectionId: string): Promise<void> {
  await call(
    'DELETE',
    `${teamPath(teamId)}/requests/${encodeURIComponent(connectionId)}`,
    undefined,
    write,
  )
}

/** Back to its owner's private connections; the administrator or the owner asks. */
export async function unshareConnection(teamId: string, connectionId: string): Promise<void> {
  await call(
    'POST',
    `${teamPath(teamId)}/requests/${encodeURIComponent(connectionId)}/unshare`,
    undefined,
    write,
  )
}

export const teamConnectionChannels = {
  'atlas:teamConnections': (_e: unknown, teamId: string) => listTeamConnections(teamId),
  'atlas:setTeamConnectionMembers': (
    _e: unknown,
    ...input: Parameters<typeof setTeamConnectionMembers>
  ) => setTeamConnectionMembers(...input),
  'atlas:removeTeamConnection': (_e: unknown, teamId: string, id: string) =>
    removeTeamConnection(teamId, id),
  'atlas:githubAppReady': (_e: unknown, teamId: string) => githubAppReady(teamId),
  'atlas:shareRequests': (_e: unknown, teamId: string) => listShareRequests(teamId),
  'atlas:requestShare': (_e: unknown, teamId: string, id: string) => requestShare(teamId, id),
  'atlas:approveShare': (_e: unknown, ...input: Parameters<typeof approveShare>) =>
    approveShare(...input),
  'atlas:declineShare': (_e: unknown, teamId: string, connectionId: string) =>
    declineShare(teamId, connectionId),
  'atlas:unshareConnection': (_e: unknown, teamId: string, connectionId: string) =>
    unshareConnection(teamId, connectionId),
}
