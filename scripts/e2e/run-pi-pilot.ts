// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-pilot.ts`. The move to Pi for one team only:
// three times over the server names the team, an Agent moves and talks, the server forgets the team, and
// the Agent goes back with the whole conversation. Only the model provider is simulated.
import { must } from './binding-access-scenarios.ts'
import { KEY, startMove } from './pi-move-setup.ts'
import { until } from './processes.ts'
import { agentOn, count, pass, prove } from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'

const ROUNDS = 3
const env: Record<string, string> = { MEXERICA_ENGINE_ENABLED: 'true' }

await prove(async () => {
  const { ai, stack, as, local, runtime, instanceId, engine, botId, ...go } = await startMove({
    env,
  })
  const { teamId } = stack
  const agent = await agentOn(stack, engine.id, { id: botId })
  const said: string[] = []
  const took = async (what: string, step: () => Promise<unknown>) => {
    const from = Date.now()

    await step()
    console.log(`${what}: ${((Date.now() - from) / 1000).toFixed(1)} s`)
  }
  /** One message and its answer, sent to the same key and model with everything said before. */
  const talk = async (word: string) => {
    await agent.send(`SAY:${word}`)
    await agent.answered(word)
    await agent.idle()
    const last = ai.requests.at(-1)!
    const missing = said.filter((earlier) => !last.text.includes(earlier))

    must(
      last.key === `Bearer ${KEY}` && last.model === 'first',
      `the same key and model for ${word}`,
    )
    must(!missing.length, `${word} to carry what was said before, without ${missing.join()}`)
    said.push(word)
  }
  const whole = async (when: string) => {
    const messages = await agent.messages()

    for (const word of said)
      for (const role of ['user', 'assistant']) {
        const times = messages.filter((m) => m.role === role && count(m.parts, word) > 0).length

        must(times === 1, `${word} of the ${role} once ${when}, got ${String(times)}`)
      }
  }
  const name = async (teams: string) => {
    env.MEXERICA_ENGINE_PI_MOVE_TEAMS = teams
    await stack.restartBackend()
    await until(
      'the computer to be back',
      async () => (await runtime('mexerica-engine'))?.local?.online,
    )
  }
  const on = async () => (await agent.read()).runtimeId

  await talk('BEFORE')
  must(
    (await go.offer()) === null || !(await go.offer()),
    'no move offered before the team is named',
  )
  await name('another-team')
  must(!(await go.offer()), 'no move offered while the server names another team')
  must(
    (await go.move({ fromRuntimeId: engine.id, runtimeId: (await runtime('pi'))!.id })).status >=
      400,
    'the move to be refused to a team not named',
  )
  pass('a team the server does not name has no way to Pi')

  for (let round = 1; round <= ROUNDS; round++) {
    await took('the server names the team', () => name(`another-team,${teamId}`))
    const { models } = (await go.offer()) as Json

    if (round === 1)
      must((await local('/copy', { instanceId, models })) === true, 'the copy of the key')
    await until('the move to be ready', async () => (await go.offer())?.ready, 3 * 60_000)
    await took('the move to Pi', () => go.moved('the move to Pi'))
    must((await on()) === (await runtime('pi'))!.id, 'the Agent on Pi')
    await talk(`ON-PI-${String(round)}`)

    await took('the server forgets the team', () => name(''))
    await talk(`STILL-ON-PI-${String(round)}`)
    must(
      (await on()) === (await runtime('pi'))!.id,
      'the Agent to stay on Pi until its owner returns it',
    )
    must((await go.offer())?.to === 'engine', 'the way back with the team forgotten')
    await took('the way back', () => go.moved('the way back'))
    must((await on()) === engine.id, 'the Agent on the built-in AI')
    await talk(`BACK-${String(round)}`)
    must(!(await go.offer()), 'no way to Pi with the team forgotten')
    await whole(`after round ${String(round)}`)
    pass(
      `round ${String(round)} of ${String(ROUNDS)}: ${String(said.length)} messages, none gone and none twice`,
    )
  }
})
