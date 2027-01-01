// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-notices.ts`. What the packaged Pi's adapter
// says of itself is no part of an answer, and an answer with the very same words is not taken for it.
import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import {
  agentOn,
  grantMexericaAi,
  pass,
  piReady,
  prove,
  startPi,
  turnRequests,
} from './run-pi-common.ts'

await prove(async () => {
  const { stack, computer } = await startPi()

  grantMexericaAi(stack, stack.email)
  const runtime = await piReady(stack, computer.deviceId)
  const agent = await agentOn(stack, runtime.id)

  // The first request is refused, so the adapter tells of a retry around each answer.
  for (const text of ['Retry finished, resuming.', 'Retrying...', 'All done.']) {
    const name = `NOTICE-${String(text.length)}`
    const before = (await agent.texts()).length

    await agent.send(steps(name, [{ status: 503, times: 1, text }]))
    await agent.answered(text)
    await agent.idle()
    const said = (await agent.texts()).slice(before).filter((line) => !line.includes(name))

    must(turnRequests(name).length > 1, `${text}: the model to be asked again`)
    must(
      JSON.stringify(said) === JSON.stringify([text]),
      `only ${text}, got ${JSON.stringify(said)}`,
    )
  }
  pass('an answer with the words of a notice stays, and the notices around it do not show')
})
