import { isTeammateBot } from './bot-presence.ts'

import type { Autonomy, AutonomyLearning, AutonomyRule, BergaBot } from './types.ts'

export type AutonomyGroup = {
  botId: string
  name: string
  suggested: AutonomyRule[]
  active: AutonomyRule[]
  learning: AutonomyLearning[]
  ended: AutonomyRule[]
}

function rank({ suggested, active, learning }: AutonomyGroup) {
  if (suggested.length > 0) return 0
  if (active.length > 0) return 1

  return learning.length > 0 ? 2 : 3
}

/** The records under the Bot that asks, the ones that wait on the person first. */
export function autonomyByBot(autonomy: Autonomy, bots: readonly BergaBot[]): AutonomyGroup[] {
  const names = new Map(bots.map((bot) => [bot.botId, bot.name]))
  const groups = new Map<string, AutonomyGroup>()

  function groupOf({ originSessionId: botId, origin }: AutonomyRule | AutonomyLearning) {
    const known = groups.get(botId)

    if (known) return known
    const name = names.get(botId) || origin
    const group = { botId, name, suggested: [], active: [], learning: [], ended: [] }

    groups.set(botId, group)

    return group
  }

  for (const rule of autonomy.rules) {
    const group = groupOf(rule)

    if (rule.status === 'suggested') group.suggested.push(rule)
    else if (rule.status === 'active') group.active.push(rule)
    else group.ended.push(rule)
  }
  for (const entry of autonomy.learning ?? []) groupOf(entry).learning.push(entry)
  for (const group of groups.values())
    group.learning.sort((a, b) => b.approvedAt.length - a.approvedAt.length)

  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

/** The person's own Bots with no record; none when the server does not say who has one. */
export function botsWithoutRecord(autonomy: Autonomy, bots: readonly BergaBot[]): BergaBot[] {
  const { originIds } = autonomy

  if (!originIds) return []

  return bots.filter((bot) => !isTeammateBot(bot) && !originIds.includes(bot.botId))
}
