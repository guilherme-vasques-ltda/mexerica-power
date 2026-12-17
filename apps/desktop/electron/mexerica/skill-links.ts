import {
  parseSkillLinkCapabilities,
  parseSkillLinks,
} from '../../src/mexerica/skill-links/contract'
import { call } from '../atlas/client'

import type { SkillScope } from '../../src/api/plan-types'
import type { LinkMode } from '../../src/mexerica/skill-links/contract'

function route(teamId: string, tail: string, scope?: SkillScope) {
  const query = scope === 'personal' ? '?scope=personal' : ''

  return `/teams/${encodeURIComponent(teamId)}/mexerica-skill-links${tail}${query}`
}

/** Whether the server offers skill links; an old server, or any failure, says no. */
async function readSkillLinkCapabilities(teamId: string): Promise<boolean> {
  try {
    return parseSkillLinkCapabilities(await call('GET', route(teamId, '/capabilities')))
  } catch {
    return false
  }
}

/** The skill links' IPC channels, spread into main.ts's (main-channels.ts). */
export const skillLinkChannels = {
  'mexerica:skillLinkCapabilities': (_e: unknown, teamId: string) =>
    readSkillLinkCapabilities(teamId),
  'mexerica:skillLinks': async (_e: unknown, teamId: string, scope?: SkillScope) =>
    parseSkillLinks(await call('GET', route(teamId, '', scope))),
  'mexerica:skillLinkMode': (
    _e: unknown,
    teamId: string,
    name: string,
    mode: LinkMode,
    scope?: SkillScope,
  ) => call('PUT', route(teamId, '/mode', scope), { name, mode }, { retry: false }),
  'mexerica:skillLinkSkip': (
    _e: unknown,
    teamId: string,
    name: string,
    commit: string,
    scope?: SkillScope,
  ) => call('POST', route(teamId, '/skip', scope), { name, commit }, { retry: false }),
  'mexerica:skillLinkLink': (
    _e: unknown,
    teamId: string,
    name: string,
    source: string,
    scope?: SkillScope,
  ) =>
    call(
      'POST',
      route(teamId, '/link', scope),
      { name, source },
      {
        retry: false,
        timeoutMs: 120_000,
      },
    ),
  'mexerica:skillLinkUnlink': (_e: unknown, teamId: string, name: string, scope?: SkillScope) =>
    call('POST', route(teamId, '/unlink', scope), { name }, { retry: false }),
}
