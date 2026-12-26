// Takes published pages off the web with the account or the team they came from (MEP-2212).
import { config } from '@/config'

import { prototypes } from '../prototypes/store'
import { sameTeam } from '../team-data/sign-in-erasure'

import { allPages, callPages } from './gateway'

import type { Prototype } from '../prototypes/store'
import type { MexericaPagesSettings } from '@/config/mexerica-pages'
import type { Filter } from 'mongodb'

/**
 * With publishing off, a page that may still be online stops the erasure, which runs again later,
 * rather than leaving the page there for good.
 */
async function nothingOnline(lines: Filter<Prototype>) {
  if (await prototypes().findOne({ ...lines, online: { $exists: true } }))
    throw new Error('Publishing is off and a page may still be online')
}

async function takeDown(
  settings: NonNullable<MexericaPagesSettings>,
  owner: string,
  from?: Set<string>,
) {
  for (const { id, version, source } of (await allPages(settings, owner)).pages)
    if (!from || from.has(source))
      await callPages(settings, 'change', owner, { id, version, action: 'delete' })
}

export async function eraseAccountPages(userId: string, settings = config.mexericaPages) {
  if (settings) await takeDown(settings, userId)
  else await nothingOnline({ userId })
  await prototypes().deleteMany({ userId })
}

export async function eraseTeamPages(teamId: string, settings = config.mexericaPages) {
  const lines = { teamId: sameTeam(teamId) }

  if (settings) {
    const owners = new Map<string, Set<string>>()

    for await (const { _id, userId } of prototypes().find({ ...lines, online: { $exists: true } }))
      owners.set(userId, (owners.get(userId) ?? new Set()).add(_id))
    for (const [owner, from] of owners) await takeDown(settings, owner, from)
  } else await nothingOnline(lines)
  await prototypes().deleteMany(lines)
}
