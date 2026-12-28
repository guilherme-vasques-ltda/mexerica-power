import {
  parseSkillPackCapabilities,
  parseSkillPacks,
} from '../../src/mexerica/skill-packs/contract.ts'
import { isRouteNotFound, parseAtlasError } from '../../src/api/errors.ts'
import { call } from '../atlas/client.ts'

import type { SkillPackScope } from '../../src/mexerica/skill-packs/contract.ts'

function route(teamId: string, tail: string, scope?: SkillPackScope) {
  const query = scope === 'personal' ? '?scope=personal' : ''

  return `/teams/${encodeURIComponent(teamId)}/mexerica-skill-packs${tail}${query}`
}

const pack = (id: string) => `/${encodeURIComponent(id)}`

/** Whether the server offers skill packs; an old server says no. */
export async function readSkillPackCapabilities(teamId: string): Promise<boolean> {
  try {
    return parseSkillPackCapabilities(await call('GET', route(teamId, '/capabilities')))
  } catch (error) {
    if (!isRouteNotFound(parseAtlasError(error))) throw error

    return false
  }
}

/** The skill packs' IPC channels, spread into main.ts's (main-channels.ts). */
export const skillPackChannels = {
  'mexerica:skillPackCapabilities': (_e: unknown, teamId: string) =>
    readSkillPackCapabilities(teamId),
  'mexerica:skillPacks': async (_e: unknown, teamId: string, scope?: SkillPackScope) =>
    parseSkillPacks(await call('GET', route(teamId, '', scope))),
  'mexerica:skillPackPreview': (_e: unknown, teamId: string, id: string, scope?: SkillPackScope) =>
    call(
      'POST',
      route(teamId, `${pack(id)}/preview`, scope),
      {},
      { retry: true, timeoutMs: 120_000 },
    ),
  'mexerica:skillPackInstall': (
    _e: unknown,
    teamId: string,
    id: string,
    input: { commitSha: string; names: string[]; reviewId: string },
    scope?: SkillPackScope,
  ) =>
    call('POST', route(teamId, `${pack(id)}/install`, scope), input, {
      retry: false,
      timeoutMs: 120_000,
    }),
  'mexerica:skillPackUpdates': (_e: unknown, teamId: string, id: string, scope?: SkillPackScope) =>
    call(
      'POST',
      route(teamId, `${pack(id)}/updates`, scope),
      {},
      { retry: true, timeoutMs: 180_000 },
    ),
  'mexerica:skillPackUpdate': (
    _e: unknown,
    teamId: string,
    id: string,
    input: {
      names: string[]
      overwriteEdited: string[]
      commits: Record<string, string>
      reviewId: string
    },
    scope?: SkillPackScope,
  ) =>
    call('POST', route(teamId, `${pack(id)}/update`, scope), input, {
      retry: false,
      timeoutMs: 180_000,
    }),
  'mexerica:skillPackRemove': (
    _e: unknown,
    teamId: string,
    id: string,
    names: string[] | undefined,
    scope?: SkillPackScope,
  ) =>
    call('POST', route(teamId, `${pack(id)}/remove`, scope), names ? { names } : {}, {
      retry: false,
    }),
}
