import { request } from '../berga/client.ts'

import { parseDelegationGuide } from './contract.ts'

import type { GuideScope } from './contract.ts'

export const delegationGuideKey = (teamId: string, userId: string) =>
  ['mexerica-delegation-guide', teamId, userId] as const

export async function readDelegationGuide(teamId: string) {
  return parseDelegationGuide(await request(teamId, { kind: 'delegationGuide' }))
}

/** Saves one guide; null restores the default. Answers with both guides as they now are. */
export async function saveDelegationGuide(teamId: string, scope: GuideScope, text: string | null) {
  return parseDelegationGuide(await request(teamId, { kind: 'setDelegationGuide', scope, text }))
}
