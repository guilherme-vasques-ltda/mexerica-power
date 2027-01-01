// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-faults.ts`. A turn on Pi that no
// person starts, and ones that lose something on the way: the connection, the server, the engine.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import { until } from './processes.ts'
import {
  agentOn,
  count,
  grantMexericaAi,
  pass,
  piOn,
  piReady,
  prove,
  startPi,
  turnRequests,
} from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'

const SLEEP_S = 15
/** Longer than the server waits for a silent computer (backend-env.ts). */
const SILENT_MS = 9_000

await prove(async () => {
  const { stack, computer, as } = await startPi({ redis: true })

  grantMexericaAi(stack, stack.email)
  const runtime = await piReady(stack, computer.deviceId)
  const workspace = join(
    computer.home,
    '.nuphos-agent',
    'users',
    String(runtime.local.ownerUserId),
    'workspace',
  )
  const agent = await agentOn(stack, runtime.id, { asks: false })

  const written = (file: string) => readFileSync(join(workspace, file), 'utf8')

  /** A turn whose command is running; then `fault`. */
  async function during(name: string, fault: () => Promise<void>) {
    const started = `${name}.started`
    const done = `${name}.done`
    const command = `echo x >> ${started}; sleep ${String(SLEEP_S)}; echo x >> ${done}`

    await agent.send(steps(name, [{ tool: 'bash', args: { command } }, { text: `END-${name}` }]))
    await until('the command to start', async () => existsSync(join(workspace, started)))
    await fault()
    await until('the command to end', async () => existsSync(join(workspace, done)))

    return () => {
      const lines = [started, done].map(written)

      must(lines.join('') === 'x\nx\n', `the command to run once, got ${JSON.stringify(lines)}`)
    }
  }

  // A computer gone silent ends the turn: nothing is sent again, and the person is told.
  const ranOnce = await during('CONNECTION-LOST', () =>
    computer.freeze(() => new Promise((done) => setTimeout(done, SILENT_MS))),
  )

  await until('the person to be told', async () =>
    JSON.stringify(await agent.messages()).includes('dropped during this turn'),
  )
  await agent.idle()
  const after = await agent.turn('After the drop', [])

  ranOnce()
  must(
    count(after.last.messages, 'CONNECTION-LOST.started; sleep') > 0,
    'the next message to go on in the conversation that was cut',
  )
  pass('a lost connection ends the turn with a notice: one command, and the next message goes on')

  {
    const name = 'SERVER-GONE'
    const once = await during(name, () => stack.restartBackend())

    await agent.answered(`END-${name}`)
    await agent.idle()
    once()
    const answers = (await agent.texts()).filter((text) => text.includes(`END-${name}`))

    must(answers.length === 1, `one answer, got ${JSON.stringify(answers)}`)
    must(
      turnRequests(name).length === 2,
      `the model asked twice, got ${String(turnRequests(name).length)}`,
    )
  }

  pass('a turn goes on after the server restarts under it: one command, one answer')

  // On the real schedule: the next minute, not a test fire.
  const trigger = await as('POST', '/agent/triggers', {
    teamId: stack.teamId,
    targetSessionId: agent.sessionId,
    name: 'Every minute',
    triggerType: 'cron',
    cronExpression: '* * * * *',
    messageTemplate: steps('SCHEDULED-WORK', [
      { tool: 'bash', args: { command: 'echo scheduled' } },
      { text: 'PI-SCHEDULED' },
    ]),
  })

  must(trigger.status < 300, `the schedule to be made, got ${trigger.text}`)
  await agent.answered('PI-SCHEDULED', 150_000)
  const removed = await as(
    'DELETE',
    `/agent/triggers/${String((trigger.body as Json).id)}?${agent.team}`,
  )

  must(removed.status < 300, `the schedule to be removed, got ${removed.text}`)
  await agent.idle()
  pass('a scheduled turn runs on Pi by itself')

  // Another engine takes Pi's place, and Pi another's, along the team's list.
  const { runtimes } = (await as('GET', `/teams/${stack.teamId}/agent-runtimes`)).body as Json
  const fixture = (runtimes as Json[]).find((r) => String(r.label).endsWith('E2E fixture agent'))!
  const fallBack = async (from: string, to: string | null) => {
    const set = await as('PUT', `/teams/${stack.teamId}/runtime-fallbacks/${from}`, {
      fallbackRuntimeId: to,
    })

    must(set.status === 200, `the fallback to be set, got ${set.text}`)
  }
  const other = await agentOn(stack, String(fixture.id), {
    title: 'On another engine',
    asks: false,
  })

  await fallBack(fixture.id, runtime.id)
  await other.send(
    `Out of usage E2E_USAGE_LIMIT ${steps('TAKEN-OVER', [{ text: 'PI-TOOK-OVER' }])}`,
  )
  await until(
    'the conversation to move to Pi',
    async () => (await other.read()).runtimeId === runtime.id,
    90_000,
  )
  await other.answered('PI-TOOK-OVER')
  await fallBack(fixture.id, null)
  pass('Pi takes over from an engine out of usage and answers')

  await fallBack(runtime.id, fixture.id)
  await computer.stop()
  await until('Pi to be offline', async () => !(await piOn(stack, computer.deviceId)))
  await agent.send('Still there? E2E_DELIVERY:pi-replaced')
  await agent.answered('ACK E2E_DELIVERY:pi-replaced')
  must((await agent.read()).runtimeId === fixture.id, 'the conversation on the other engine')
  pass('another engine takes over when Pi’s computer is off')
})
