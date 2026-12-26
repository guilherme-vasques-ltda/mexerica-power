// #4083: a Bot's instructions changed while its runtime session runs reach its next turn,
// and a turn with nothing changed keeps the running agent. Runs in the E2E Bot's chat.
import { agentLog } from '../agent-log.ts'
import { openBotChat } from '../channel-quotes.ts'
import { inDatabase } from '../database.ts'
import { until } from '../processes.ts'
import { send } from '../ui.ts'

import type { Stack } from '../stack.ts'
import type { Scenario } from '../ui.ts'

/** Sets the E2E Bot's instructions, the field `update_self` and the owner's edit write, and returns the old ones. */
function setInstructions(stack: Stack, instructions: string | null): string | null {
  return JSON.parse(
    inDatabase(
      stack.mongoUri,
      `const bots = db.collection('agent_conversations')
    const bot = await bots.findOne({ title: 'E2E Bot', avatar: { $exists: true } })
    const next = JSON.parse(process.argv[2])
    await bots.updateOne({ _id: bot._id }, next === null ? { $unset: { instructions: '' } } : { $set: { instructions: next } })
    console.log(JSON.stringify(bot.instructions ?? null))`,
      JSON.stringify(instructions),
    ),
  ) as string | null
}

/** Sends a turn to the Bot and returns the rule its agent held then, from the latest of the
 *  system prompt it opened or loaded with and the updates its turns carried, and its session. */
async function askRule(stack: Stack, page: Parameters<Scenario['run']>[0], marker: string) {
  await send(page, `Which rule do you follow? E2E_DELIVERY:${marker}`)
  let log: ReturnType<typeof agentLog> = []
  let start = -1

  // Until the turn has finished: a Bot still at work reads busy to the scenarios after this one.
  await until(`the Bot to finish ${marker}`, async () => {
    log = agentLog(stack)
    start = log.findIndex(
      (line) => line.event === 'start' && line.marker === `E2E_DELIVERY:${marker}`,
    )

    return log.some((line) => line.event === 'finish' && line.marker === `E2E_DELIVERY:${marker}`)
  })
  const { sessionId } = log[start] ?? { sessionId: '' }
  const held = log
    .slice(0, start + 1)
    .findLast(
      (line) =>
        line.sessionId === sessionId &&
        (['session', 'loaded'].includes(line.event) || Boolean(line.update)),
    )

  return { rule: (held?.event === 'start' ? held.update : held?.rule) ?? 'none', sessionId }
}

/** When the fixture agent opened or loaded this session. */
const openings = (stack: Stack, sessionId: string) =>
  agentLog(stack).filter(
    (line) => line.sessionId === sessionId && ['session', 'loaded'].includes(line.event),
  )

/** How many turns marked `marker` the fixture agent has finished. */
const finished = (stack: Stack, marker: string) =>
  agentLog(stack).filter((line) => line.event === 'finish' && line.marker === marker).length

const scenario: Scenario = {
  name: "a Bot's instructions changed mid-session reach its next turn; an unchanged turn keeps its agent",
  run: async (page, stack) => {
    const before = setInstructions(stack, 'Answer by the rule E2E_RULE:alpha.')

    try {
      await openBotChat(page)
      // The first turn after the change carries it to the running agent.
      const first = await askRule(stack, page, 'rule-alpha')

      if (first.rule !== 'alpha') throw new Error(`The Bot followed ${String(first.rule)}`)
      const opened = openings(stack, first.sessionId).length
      // Nothing changed: the same agent answers, not reloaded.
      const again = await askRule(stack, page, 'rule-alpha-again')

      if (again.rule !== 'alpha' || again.sessionId !== first.sessionId)
        throw new Error(`An unchanged turn answered ${JSON.stringify(again)}`)
      if (openings(stack, first.sessionId).length !== opened)
        throw new Error('A turn with the same instructions reloaded the agent')

      // The owner rewrites them while the session runs: the next turn follows the new ones,
      // which reach the running agent with that turn. Reloading would not: agents keep the
      // system prompt their session started with.
      setInstructions(stack, 'Answer by the rule E2E_RULE:beta.')
      const changed = await askRule(stack, page, 'rule-beta')

      if (changed.rule !== 'beta')
        throw new Error(`After the edit the Bot still followed ${String(changed.rule)}`)
      if (changed.sessionId !== first.sessionId)
        throw new Error('The edit started a new conversation instead of loading this one')
      if (openings(stack, first.sessionId).length !== opened)
        throw new Error('The edit reloaded the agent instead of telling it in the turn')

      // The question card wakes the same conversation without the Desktop composer's chart,
      // UI and notebook tools. The agent reloads only to pick up that different list.
      const desktopVersion = openings(stack, first.sessionId).at(-1)?.toolsVersion

      if (!desktopVersion) throw new Error('The Desktop turn has no tool list version')
      const answered = finished(stack, 'E2E_DELIVERY:answered')

      await send(page, 'Ask me E2E_ASK E2E_DELIVERY:live-ask')
      await until(
        'the question to be asked',
        async () => finished(stack, 'E2E_DELIVERY:live-ask') > 0,
      )
      await page.getByRole('button', { name: 'E2E_DELIVERY:answered' }).last().click()
      await until(
        'the woken turn to finish',
        async () => finished(stack, 'E2E_DELIVERY:answered') > answered,
      )
      const awake = openings(stack, first.sessionId).slice(opened)

      if (
        awake.length !== 1 ||
        awake[0]?.event !== 'loaded' ||
        !awake[0].toolsVersion ||
        awake[0].toolsVersion === desktopVersion
      )
        throw new Error('The answer did not load the same conversation with a different tool list')

      const after = await askRule(stack, page, 'after-wake')
      const resumed = openings(stack, first.sessionId).slice(opened)

      if (after.sessionId !== first.sessionId || after.rule !== 'beta')
        throw new Error(
          'Returning to the composer lost the conversation or its edited instructions',
        )
      if (
        resumed.length !== 2 ||
        resumed[1]?.event !== 'loaded' ||
        resumed[1].toolsVersion !== desktopVersion
      )
        throw new Error('Returning to the composer did not restore its tool list in one load')
    } finally {
      setInstructions(stack, before)
    }
  },
}

export default scenario
