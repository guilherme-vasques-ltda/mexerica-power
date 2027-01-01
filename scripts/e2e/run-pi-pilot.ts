// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-pilot.ts`. The server's switch for Pi,
// opened and closed three times: Agents go back by themselves with the whole conversation, and one on a
// model only Pi has keeps what it is sent until its owner chooses. Only the provider is simulated.
import { must } from './binding-access-scenarios.ts'
import { KEY, startMove } from './pi-move-setup.ts'
import { keyModels, signInPi } from './pi-sign-in.ts'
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

  const ONLY_PI_KEY = 'e2e-only-in-pi'
  let shared = ''
  let onlyPi = ''
  /** An Agent made on Pi, on this model, that already answered there. */
  const madeOnPi = async (title: string, model: string, word: string) => {
    const made = await agentOn(stack, (await runtime('pi'))!.id as string, { title })
    const chosen = await as(
      'PATCH',
      `/agent/conversations/${made.sessionId}/model-config?${made.team}`,
      { configId: 'model', value: model },
    )

    must(chosen.status === 200, `the model to be chosen, got ${chosen.text}`)
    await made.send(`SAY:${word}`)
    await made.answered(word)
    await made.idle()

    return made
  }
  const answers = async (made: Awaited<ReturnType<typeof agentOn>>, word: string) =>
    (await made.messages()).filter((m) => m.role === 'assistant' && count(m.parts, word) > 0).length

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
    const before = await keyModels(as, teamId, pi)

    if (!onlyPi) {
      shared = before.find((id) => id.endsWith('/first'))!
      await signInPi(as, teamId, pi, ['mexerica-new:openai-chat', ai.baseUrl, ONLY_PI_KEY, 'first'])
      await until(
        'the model only Pi has',
        async () => {
          onlyPi = (await keyModels(as, teamId, pi)).find((id) => !before.includes(id)) ?? ''

          return onlyPi
        },
        3 * 60_000,
      )
    }
    const n = String(round)
    const born = await madeOnPi(`Made on Pi ${n}`, shared, `BORN-ON-${n}`)
    const only = await madeOnPi(`Only on Pi ${n}`, onlyPi, `ONLY-ON-${n}`)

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
    await until(
      'the Agent made on Pi on the built-in AI',
      async () => (await born.read()).runtimeId === engine.id,
      60_000,
    )
    await born.send(`SAY:BORN-OFF-${n}`)
    await born.answered(`BORN-OFF-${n}`)
    await born.idle()
    must(ai.requests.at(-1)!.key === `Bearer ${KEY}`, 'the Agent made on Pi on the same key')

    const asked = ai.requests.length
    const held = `HELD-${n}`

    await only.send(`SAY:${held}`)
    await new Promise((resolve) => setTimeout(resolve, 45_000))
    const waiting = await only.read()

    must(ai.requests.length === asked, 'nothing asked of any AI while the message waits')
    must(waiting.runtimeId === pi, 'nothing chosen for the person')
    must((waiting.runtimeState as Json).modelOff === true, 'the conversation to say why it waits')
    must((await answers(only, held)) === 0, 'no answer while it waits')
    await took('the message kept, from the choice to its answer', async () => {
      const choose = () =>
        as('POST', `/agent/bots/${only.sessionId}/engine?${only.team}`, {
          teamId,
          fromRuntimeId: pi,
          runtimeId: engine.id,
          model: 'second',
        })
      const both = await Promise.all([choose(), choose()])

      must(
        both.filter(({ status }) => status === 200).length === 1,
        `one of two clicks to count, got ${both.map(({ text }) => text).join()}`,
      )
      await only.answered(held)
    })
    await only.idle()
    const last = ai.requests.at(-1)!

    must(last.model === 'second' && last.key === `Bearer ${KEY}`, 'the answer on the model chosen')
    must(last.text.includes(`ONLY-ON-${n}`), 'what was said before to go along')
    must((await answers(only, held)) === 1, 'one answer to the message kept')
    pass(
      `round ${String(round)} of ${String(ROUNDS)}: ${String(said.length)} messages, none gone and none twice; the Agent made on Pi is back, and the one on a model only Pi has went on after the choice`,
    )
  }
})
