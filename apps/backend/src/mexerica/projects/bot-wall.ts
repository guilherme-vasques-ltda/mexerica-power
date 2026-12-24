// The line around a project's own Bot (MEP-1974), between agents only: a person and the apps pass an
// `observer` of null. No agent outside reads or messages the Bot, and the Bot, with the work it
// opened, reaches only conversations of its own project. As with the reserved Bots (MEP-1574) this
// covers Mexerica's own surfaces; it promises nothing about an agent's own shell.
import { agentConversations } from '@/lib/agent/db/shared'

import { isProjectBot, projectBotAbove } from './bot-marker'

const MARKS = { sessionId: 1, projectBotOf: 1, projectBotId: 1, mexericaProjectId: 1 } as const

const marksOf = (sessionId: string) =>
  agentConversations().findOne({ sessionId }, { projection: MARKS })

/** Whether `observer` (an agent's own session; '' when unknown) may reach `target`. */
export async function insideProjectWall(observer: string, target: string): Promise<boolean> {
  if (observer === target) return true
  const [from, to] = await Promise.all([observer ? marksOf(observer) : null, marksOf(target)])
  const bot = projectBotAbove(from)

  if (isProjectBot(to)) return bot === target
  if (!bot) return true

  return Boolean(to?.mexericaProjectId) && to?.mexericaProjectId === from?.mexericaProjectId
}

/** The one project whose conversations this agent lists; undefined when it is no project's Bot. */
export async function projectListedFor(observer: string): Promise<string | undefined> {
  const from = observer ? await marksOf(observer) : null

  return projectBotAbove(from) ? from?.mexericaProjectId : undefined
}

/** The projects' Bots of these teams an agent may not reach. */
export async function hiddenProjectBots(teamIds: string[], observer: string): Promise<string[]> {
  if (teamIds.length === 0) return []
  const bots = await agentConversations()
    .find(
      { teamId: { $in: teamIds }, projectBotOf: { $exists: true } },
      { projection: { sessionId: 1 } },
    )
    .toArray()

  if (bots.length === 0) return []
  const own = observer ? projectBotAbove(await marksOf(observer)) : null

  return bots.flatMap((bot) => (bot.sessionId === own ? [] : [bot.sessionId]))
}

/** Whether this conversation keeps to the project's memory: its Bot, and the work it opened. */
export async function projectBotOfSession(sessionId: string): Promise<string | null> {
  return sessionId ? projectBotAbove(await marksOf(sessionId)) : null
}
