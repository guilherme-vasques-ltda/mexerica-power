// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-reopen.ts`. The app closed and opened
// again: looking at the chat of an Agent on Pi opens its session early, and a message posted in that
// moment has to reach Mexerica AI all the same. Posted at several distances from the early opening.
import { setTimeout as sleep } from 'node:timers/promises'

import { must } from './binding-access-scenarios.ts'
import { until } from './processes.ts'
import {
  agentOn,
  count,
  grantMexericaAi,
  pass,
  piReady,
  prove,
  requests,
  startPi,
} from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'

const DELAYS_MS = [0, 400, 1200, 4000]

await prove(async () => {
  const { stack, computer, as } = await startPi({ redis: true })
  const { teamId } = stack

  grantMexericaAi(stack, stack.email)
  const runtime = await piReady(stack, computer.deviceId)
  const agent = await agentOn(stack, runtime.id)
  const chat = String(((await as('POST', '/agent/channels', { teamId })).body as Json).sessionId)
  const joined = await as('POST', `/agent/conversations/${chat}/agents`, {
    teamId,
    sessionId: agent.sessionId,
  })

  must(joined.status < 300, `the Agent to join its chat, got ${joined.text}`)
  const post = async (text: string) => {
    const sent = await as('POST', `/agent/conversations/${chat}/channel-messages`, { teamId, text })

    must(sent.status < 300, `the post to be taken, got ${sent.text}`)
  }
  const heard = (text: string) => requests().some((request) => count(request.messages, text) > 0)

  await post('PI-FIRST-POST')
  await until('the first post to reach the model', async () => heard('PI-FIRST-POST'), 2 * 60_000)
  await agent.idle()

  for (const delay of DELAYS_MS) {
    const text = `PI-AFTER-${String(delay)}-MS`

    await computer.stop()
    await computer.start()
    await piReady(stack, computer.deviceId)
    await as('GET', `/agent/conversations/${agent.sessionId}/model-config?${agent.team}&writing=1`)
    await sleep(delay)
    await post(text)
    await until(`the post ${text} to reach the model`, async () => heard(text), 60_000)
    await agent.idle()
    pass(
      `after the app opens again, a message ${String(delay)} ms after looking at the chat is read`,
    )
  }
})
