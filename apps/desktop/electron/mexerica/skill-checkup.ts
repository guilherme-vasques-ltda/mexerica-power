import { offersCheckup, parseCheckup } from '../../shared/mexerica/skill-checkup.ts'
import { call } from '../atlas/client.ts'

import type { PassageTarget } from '../../shared/mexerica/skill-checkup.ts'
import type { SkillLinkScope as SkillScope } from '../../shared/mexerica/skill-links.ts'

const route = (teamId: string, tail: string, scope: SkillScope) =>
  `/teams/${encodeURIComponent(teamId)}/mexerica-skill-checkup${tail}${scope === 'personal' ? '?scope=personal' : ''}`
/** Every skill is read and checked, so a team with many takes a while. */
const options = { retry: false, timeoutMs: 120_000 }

/** An old server does not have the route; any other failure is an error. */
async function offered(teamId: string): Promise<boolean> {
  let old = false

  try {
    return offersCheckup(
      await call('GET', route(teamId, '/capabilities', 'team'), undefined, {
        onHttpError: (status) => {
          old = status === 404
        },
      }),
    )
  } catch (error) {
    if (old) return false
    throw error
  }
}

/** The IPC channels of Analyze all, spread into main.ts's (main-channels.ts). */
export const skillCheckupChannels = {
  'mexerica:skillCheckupOffered': (_e: unknown, teamId: string) => offered(teamId),
  'mexerica:skillCheckup': async (_e: unknown, teamId: string, scope: SkillScope) =>
    parseCheckup(await call('GET', route(teamId, '', scope), undefined, options)),
  'mexerica:skillPassages': (
    _e: unknown,
    teamId: string,
    scope: SkillScope,
    target: PassageTarget,
  ) => call('POST', route(teamId, '/passages', scope), target, options),
  'mexerica:skillRemovePassages': (
    _e: unknown,
    teamId: string,
    scope: SkillScope,
    target: PassageTarget & { digest: string },
  ) => call('POST', route(teamId, '/remove-passages', scope), target, options),
  'mexerica:skillDescribe': (
    _e: unknown,
    teamId: string,
    scope: SkillScope,
    name: string,
    description: string,
  ) => call('POST', route(teamId, '/description', scope), { name, description }, options),
}
