// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-topics.ts`. A private topic of an
// Agent on Pi, beside the Agent's own conversation, and work one Agent hands to another.
import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import { until } from './processes.ts'
import {
  agentOn,
  count,
  grantMexericaAi,
  pass,
  piReady,
  prove,
  startPi,
  turnRequests,
} from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'

await prove(async () => {
  const { stack, computer, as } = await startPi({ redis: true })

  grantMexericaAi(stack, stack.email)
  const runtime = await piReady(stack, computer.deviceId)
  const agent = await agentOn(stack, runtime.id)
  const main = await agent.turn('Only in the main conversation', [])
  const topics = `/agent/conversations/${agent.sessionId}/topics`
  const created = await as('POST', topics, {
    teamId: stack.teamId,
    instructions: 'PI-TOPIC-RULE',
  })

  must(created.status === 201, `the topic to be made, got ${created.text}`)
  const topic = await agentOn(stack, runtime.id, { id: String((created.body as Json).sessionId) })
  const first = await topic.turn('Make a file', [
    { tool: 'bash', args: { command: 'echo PI-TOPIC-FILE > topic.txt && cat topic.txt' } },
  ])

  must(
    JSON.stringify(first.last.messages.at(-1)).includes('PI-TOPIC-FILE'),
    `the command's output, got ${JSON.stringify(first.last.messages.at(-1))}`,
  )
  must(count(first.last.messages, 'PI-TOPIC-RULE') > 0, 'the topic’s instructions to reach Pi')
  must(count(first.last.messages, main.marker) === 0, 'the main conversation to stay out of it')
  const second = await topic.turn('Go on', [])

  must(count(second.last.messages, first.marker) > 0, 'the topic to remember its first turn')
  const back = await agent.turn('Back in the main conversation', [])

  must(count(back.last.messages, main.marker) > 0, 'the main conversation to remember its own')
  must(count(back.last.messages, 'PI-TOPIC-FILE') === 0, 'the topic to stay out of the main one')
  const listed = (await as('GET', `${topics}?${agent.team}`)).body as Json

  must(
    (listed.topics as Json[]).some((t) => t.sessionId === topic.sessionId),
    `the topic to be listed, got ${JSON.stringify(listed.topics)}`,
  )
  pass(
    `a private topic works on Pi, apart from the Agent's conversation (cards: ${first.cards.length})`,
  )

  const other = await agentOn(stack, runtime.id, { title: 'Second Pi Agent' })
  const handed = await agent.turn('Hand this over', [
    {
      tool: 'mcp__nuphos_tools__send_message_to_thread',
      args: {
        label: 'Hand over',
        threadId: other.sessionId,
        prompt: steps('PI-HANDED-WORK', [
          {
            tool: 'mcp__nuphos_tools__send_message_to_thread',
            args: {
              label: 'Answer',
              threadId: agent.sessionId,
              prompt: steps('PI-HANDED-RESULT', [{ text: 'PI-HEARD' }]),
            },
          },
          { text: 'PI-HANDED-DONE' },
        ]),
      },
    },
  ])

  console.log('handing over answered', JSON.stringify(handed.last.messages.at(-1)).slice(0, 300))
  await until(
    'the other Agent to do the work and answer',
    async () => {
      if (await other.waiting()) await other.decide('allow')

      return (await agent.texts()).some((text) => text.includes('PI-HEARD'))
    },
    3 * 60_000,
  )
  must(
    (await other.texts()).some((text) => text.includes('PI-HANDED-DONE')),
    'the work to be in the other Agent’s conversation',
  )
  must(turnRequests('PI-HANDED-RESULT').length > 0, 'the result to reach the first Agent’s model')
  pass(`another Agent on Pi does the work it is handed and answers (cards: ${handed.cards.length})`)
})
