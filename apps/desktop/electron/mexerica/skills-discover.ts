import {
  parseDiscoverCapabilities,
  parseDiscoverPreview,
  parseDiscoverSkills,
} from '../../shared/mexerica/skills-discover.ts'
import { isRouteNotFound, parseAtlasError } from '../../src/api/errors.ts'
import { call } from '../atlas/client.ts'

import type { DiscoverScope } from '../../shared/mexerica/skills-discover.ts'

const base = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/mexerica-skills-discover`

/** The categories the server offers; an old server offers none. */
async function readDiscoverCapabilities(teamId: string): Promise<string[] | null> {
  try {
    return parseDiscoverCapabilities(await call('GET', `${base(teamId)}/capabilities`))
  } catch (error) {
    if (!isRouteNotFound(parseAtlasError(error))) throw error

    return null
  }
}

/** Discover's IPC channels, spread into main.ts's (main-channels.ts). */
export const skillsDiscoverChannels = {
  'mexerica:skillsDiscoverCapabilities': (_e: unknown, teamId: string) =>
    readDiscoverCapabilities(teamId),
  'mexerica:skillsDiscoverSearch': async (
    _e: unknown,
    teamId: string,
    query: string,
    category: string,
  ) => {
    const params = new URLSearchParams({ q: query, category })

    return parseDiscoverSkills(await call('GET', `${base(teamId)}/search?${params.toString()}`))
  },
  'mexerica:skillsDiscoverPreview': async (
    _e: unknown,
    teamId: string,
    id: string,
    scope?: DiscoverScope,
  ) => {
    const query = scope === 'personal' ? '?scope=personal' : ''
    const preview = parseDiscoverPreview(
      await call(
        'POST',
        `${base(teamId)}/preview${query}`,
        { id },
        { retry: false, timeoutMs: 120_000 },
      ),
    )

    if (!preview) throw new Error('The server sent a preview this app cannot read')

    return preview
  },
}
