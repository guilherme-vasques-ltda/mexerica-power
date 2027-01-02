import { offersTrial, parseTrialItem, parseTrialOffer } from '../../shared/mexerica/skill-trial.ts'
import { call } from '../atlas/client.ts'

import type { SkillLinkScope as SkillScope } from '../../shared/mexerica/skill-links.ts'
import type { TrialMark, TrialRef, TrialStart } from '../../shared/mexerica/skill-trial.ts'

const route = (teamId: string, tail: string, scope: SkillScope = 'team') =>
  `/teams/${encodeURIComponent(teamId)}/mexerica-skill-trial${tail}${scope === 'personal' ? '?scope=personal' : ''}`
const skill = (name: string) => `/skills/${encodeURIComponent(name)}`
const trial = ({ name, id }: TrialRef) => `${skill(name)}/${encodeURIComponent(id)}`
const options = { retry: false, timeoutMs: 30_000 }

/** Null from an old server, or one with the tests switched off; any other failure is an error. */
async function orOld<T>(path: string, parse: (answer: unknown) => T): Promise<T | null> {
  let old = false

  try {
    return parse(
      await call('GET', path, undefined, {
        timeoutMs: options.timeoutMs,
        onHttpError: (status) => {
          old = status === 404
        },
      }),
    )
  } catch (error) {
    if (old) return null
    throw error
  }
}

const post = async (path: string, body: object = {}) =>
  parseTrialItem(await call('POST', path, body, options))

/** The IPC channels of a skill's test, spread into main.ts's (main-channels.ts). */
export const skillTrialChannels = {
  'mexerica:skillTrialOffered': async (_e: unknown, teamId: string) =>
    (await orOld(route(teamId, '/capabilities'), offersTrial)) === true,
  'mexerica:skillTrialOffer': (_e: unknown, teamId: string, scope: SkillScope, name: string) =>
    orOld(route(teamId, skill(name), scope), parseTrialOffer),
  'mexerica:skillTrialStart': (
    _e: unknown,
    teamId: string,
    scope: SkillScope,
    { name, ...body }: TrialStart,
  ) => post(route(teamId, skill(name), scope), body),
  'mexerica:skillTrial': async (_e: unknown, teamId: string, scope: SkillScope, ref: TrialRef) =>
    parseTrialItem(await call('GET', route(teamId, trial(ref), scope), undefined, options)),
  'mexerica:skillTrialStop': (_e: unknown, teamId: string, scope: SkillScope, ref: TrialRef) =>
    post(route(teamId, `${trial(ref)}/stop`, scope)),
  'mexerica:skillTrialResume': (_e: unknown, teamId: string, scope: SkillScope, ref: TrialRef) =>
    post(route(teamId, `${trial(ref)}/resume`, scope)),
  'mexerica:skillTrialMark': (
    _e: unknown,
    teamId: string,
    scope: SkillScope,
    { index, side, right, ...ref }: TrialMark,
  ) => post(route(teamId, `${trial(ref)}/marks`, scope), { index, side, right }),
}
