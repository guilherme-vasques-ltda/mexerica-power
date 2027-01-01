// The line around a project's own Bot (MEP-1974), between agents only: a person and the apps pass an
// `observer` of null. No agent outside reads or messages the Bot or the work it opened, and they reach
// only conversations of their own project. Berga follows its person's work, so it reads what the Bot
// opened and messages none of it. As with the reserved Bots (MEP-1574) this covers Mexerica's own
// surfaces; it promises nothing about an agent's own shell.
import { agentConversations } from '@/lib/agent/db/shared'

import { isBerga } from '../berga/marker'

import { isProjectBot, projectBotAbove } from './bot-marker'

const MARKS = {
  sessionId: 1,
  teamId: 1,
  projectBotOf: 1,
  projectBotId: 1,
  projectVisit: 1,
  mexericaProjectId: 1,
  'metadata.source': 1,
} as const

const marksOf = (sessionId: string) =>
  agentConversations().findOne({ sessionId }, { projection: MARKS })

/** Whether `observer` (an agent's own session; '' when unknown) may act on `target`, or only read it. */
export async function insideProjectWall(
  observer: string,
  target: string,
  { reading = false } = {},
): Promise<boolean> {
  if (observer === target) return true
  const [from, to] = await Promise.all([observer ? marksOf(observer) : null, marksOf(target)])
  const bot = projectBotAbove(from)

  if (isProjectBot(to)) return bot === target
  // A cited Agent's side conversation for a project (MEP-2961) is reached only by its own work.
  if (to?.projectVisit) return from?.projectVisit?.visitId === to.projectVisit.visitId
  // Nor does that work act on anything outside it.
  if (from?.projectVisit && !reading) return false
  if (!bot) {
    // A deleted project's Bot, back from the archive, is one Berga may give work to like any other.
    const released = to?.projectBotId === target

    return !to?.projectBotId || (isBerga(from) && (reading || released))
  }

  return Boolean(to?.mexericaProjectId) && to?.mexericaProjectId === from?.mexericaProjectId
}

/**
 * What this agent's own lists are narrowed to: its project, itself alone once it left the project,
 * and everything but the projects' own work when it is no project's Bot.
 */
export async function projectListing(observer: string): Promise<Record<string, unknown>> {
  const from = observer ? await marksOf(observer) : null

  if (!projectBotAbove(from)) return isBerga(from) ? {} : { projectBotId: { $exists: false } }

  return from?.mexericaProjectId
    ? { mexericaProjectId: from.mexericaProjectId }
    : { sessionId: observer }
}

/**
 * Every conversation a project's Bot, or work it opened, may reach: its project's, and itself. Null
 * for any other agent. What each of them may be read by is still checked where it is read.
 */
export async function projectLine(observer: string): Promise<Set<string> | null> {
  const from = observer ? await marksOf(observer) : null

  if (!from || !projectBotAbove(from)) return null
  const { teamId, mexericaProjectId } = from
  const inside =
    teamId && mexericaProjectId
      ? await agentConversations()
          .find({ teamId, mexericaProjectId }, { projection: { sessionId: 1 } })
          .toArray()
      : []

  return new Set([observer, ...inside.map((one) => one.sessionId)])
}

/**
 * The projects' Bots of these teams, with the work they opened, that an agent may not reach; with
 * `reading: false`, the work Berga only reads too.
 */
export async function hiddenProjectBots(
  teamIds: string[],
  observer: string,
  { reading = true } = {},
): Promise<string[]> {
  if (teamIds.length === 0) return []
  const teamId = { $in: teamIds }
  const [from, marked] = await Promise.all([
    observer ? marksOf(observer) : null,
    agentConversations()
      .find(
        {
          $or: [
            { teamId, projectBotOf: { $exists: true } },
            { teamId, projectBotId: { $exists: true } },
            { teamId, projectVisit: { $exists: true } },
          ],
        },
        { projection: MARKS },
      )
      .toArray(),
  ])
  const own = projectBotAbove(from)
  // As in `insideProjectWall`: work is read, and the Bot of a deleted project is one like any other.
  const forBerga = (one: (typeof marked)[number]) =>
    isBerga(from) && !isProjectBot(one) && (reading || one.projectBotId === one.sessionId)

  return marked.flatMap((one) => {
    if (one.projectVisit)
      return one.projectVisit.visitId === from?.projectVisit?.visitId ? [] : [one.sessionId]

    return projectBotAbove(one) === own || forBerga(one) ? [] : [one.sessionId]
  })
}

/** Whether this conversation keeps to the project's memory: its Bot, and the work it opened. */
export async function projectBotOfSession(sessionId: string): Promise<string | null> {
  return sessionId ? projectBotAbove(await marksOf(sessionId)) : null
}
