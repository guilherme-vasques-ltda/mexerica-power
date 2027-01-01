// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-pilot.ts`. The server's switch for Pi,
// opened and closed three times: an Agent moves and talks, then goes back by itself with the whole
// conversation. Only the model provider is simulated.
import { must } from './binding-access-scenarios.ts'
import { KEY, startMove } from './pi-move-setup.ts'
import { until } from './processes.ts'
import { agentOn, count, pass, prove } from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'

const ROUNDS = 3
const env: Record<string, string> = { MEXERICA_ENGINE_ENABLED: 'true', MEXERICA_PI: 'off' }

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
  /** The server starts again with this position of the switch. */
  const position = async (to: string, teams = '') => {
    env.MEXERICA_PI = to
    env.MEXERICA_PI_TEAMS = teams
    await stack.restartBackend()
    await until(
      'the computer to be back',
      async () => (await runtime('mexerica-engine'))?.local?.online,
    )
  }
  const on = async () => (await agent.read()).runtimeId
  /** The computer heard the switch and nothing of Pi came of it. */
  const closed = async (when: string) => {
    await new Promise((resolve) => setTimeout(resolve, 20_000))
    must(!(await runtime('pi')), `no Pi on the computer ${when}`)
    must(!(await go.offer()), `no move offered ${when}`)
  }

  await talk('BEFORE')
  await closed('with the switch off')
  await position('teams', 'another-team')
  await closed('with another team on the list')
  pass('a team without the switch sees no Pi and is offered no move')

  let born: Awaited<ReturnType<typeof agentOn>> | undefined

  for (let round = 1; round <= ROUNDS; round++) {
    const [to, teams] = round === 2 ? ['everyone'] : ['teams', `another-team,${teamId}`]

    await took(`the switch to ${to}`, () => position(to!, teams))
    if (round === 1)
      must((await local('/copy', { instanceId, models: ['first', 'second'] })) === true, 'the copy')
    // A Pi with no key and no Mexerica AI is not shown to its person.
    await until('Pi on the computer', async () => (await runtime('pi'))?.local?.online, 3 * 60_000)
    await until('the move to be ready', async () => (await go.offer())?.ready, 3 * 60_000)
    await took('the move to Pi', () => go.moved('the move to Pi'))
    const pi = (await runtime('pi'))!.id as string

    must((await on()) === pi, 'the Agent on Pi')
    await talk(`ON-PI-${String(round)}`)
    if (!born) {
      born = await agentOn(stack, pi, { title: 'Made on Pi' })
      await born.send('SAY:BORN-ON')
      await born.answered('BORN-ON')
      await born.idle()
    }

    await took('the switch to off and the Agent back by itself', async () => {
      await position('off')
      await until(
        'the Agent on the built-in AI',
        async () => (await on()) === engine.id,
        2 * 60_000,
      )
    })
    await talk(`BACK-${String(round)}`)
    must(!(await go.offer()), 'no way to Pi with the switch off')
    await whole(`after round ${String(round)}`)
    await born.send(`SAY:BORN-OFF-${String(round)}`)
    await born.answered(`BORN-OFF-${String(round)}`)
    await born.idle()
    must((await born.read()).runtimeId === pi, 'the Agent made on Pi to stay there')
    pass(
      `round ${String(round)} of ${String(ROUNDS)}: ${String(said.length)} messages, none gone and none twice; an Agent made on Pi still answers`,
    )
  }
})
