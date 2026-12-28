// One short notice a team's administrator writes for everyone in it (MEP-1794). It is for people:
// no prompt reads it, so it never reaches a Bot.
import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import { sameTeam } from '../team-data/sign-in-erasure'

import type { TeamDataEntry } from '../team-data/registry'

export const NOTICE_MAX_CHARS = 200
export const NOTICE_MAX_DAYS = 90
const COLLECTION = 'mexerica_team_notices'

type NoticeRow = { _id: string; text: string; until: Date; revision: string; userId: string }
export type TeamNotice = { text: string; until: string; revision: string }

/** The same canonical team key the deletion registry matches on: ids come in any letter case. */
const key = (teamId: string) => teamId.trim().toLowerCase()
const notices = () => db().collection<NoticeRow>(COLLECTION)

export async function readTeamNotice(teamId: string): Promise<TeamNotice | null> {
  const row = await notices().findOne({ _id: key(teamId), until: { $gt: new Date() } })

  return row && { text: row.text, until: row.until.toISOString(), revision: row.revision }
}

/**
 * Publishes over the notice the administrator was looking at (`seen`, null for none), and answers
 * null when another one took its place since.
 */
export async function publishTeamNotice(
  teamId: string,
  userId: string,
  { text, until, seen }: { text: string; until: Date; seen: string | null },
): Promise<TeamNotice | null> {
  const revision = crypto.randomUUID()
  const set = { $set: { text, until, revision, userId } }

  try {
    const { matchedCount, upsertedCount } = seen
      ? await notices().updateOne({ _id: key(teamId), revision: seen }, set)
      : await notices().updateOne({ _id: key(teamId), until: { $lte: new Date() } }, set, {
          upsert: true,
        })

    if (!matchedCount && !upsertedCount) return null
  } catch (error) {
    // Nothing was on screen, and a notice still in force already holds the team's one place.
    if (error instanceof MongoServerError && error.code === 11_000) return null
    throw error
  }

  return { text, until: until.toISOString(), revision }
}

/** Whether the notice the administrator was looking at is gone; false when it is another one now. */
export async function removeTeamNotice(teamId: string, seen: string): Promise<boolean> {
  const { deletedCount } = await notices().deleteOne({ _id: key(teamId), revision: seen })

  return deletedCount > 0 || !(await readTeamNotice(teamId))
}

export const TEAM_NOTICE_TEAM_DATA: TeamDataEntry = {
  collection: COLLECTION,
  holds: 'The one short notice an administrator shows to everyone in the team',
  exported: false,
  why: 'The compatible team ZIP does not carry it; a notice is short-lived and is written again',
  eraseTeam: (teamId) => notices().deleteMany({ _id: sameTeam(teamId) as never }),
  eraseAccount: (userId) => notices().deleteMany({ userId }),
}
