// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-replies.ts`. Suggested replies in the
// owner's private chat with an Agent, with the check that decides whether to suggest: on the built-in
// AI, and then on Pi, with the model that answered, with another one and with a connection left behind.
import { must } from './binding-access-scenarios.ts'
import { dispatched, steps } from './mexerica-ai-steps.ts'
import { startMove } from './pi-move-setup.ts'
import { until } from './processes.ts'
import { agentOn, pass, prove } from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'

const ROUTE = '/mexerica-reply-suggestions'
const REPLY = 'Use the blue one, please'

await prove(async () => {
  const { ai, stack, as, local, runtime, instanceId, engine, botId, ...go } = await startMove()
  const { teamId } = stack
  const agent = await agentOn(stack, engine.id, { id: botId })
  const chat = String(((await as('POST', '/agent/channels', { teamId })).body as Json).sessionId)
  const joined = await as('POST', `/agent/conversations/${chat}/agents`, {
    teamId,
    sessionId: botId,
  })

  must(joined.status < 300, `the Agent to join its chat, got ${joined.text}`)
  let verdict = 'true'
  let asked = 0
  let tools = ''

  ai.script.say = (conversation) =>
    conversation.includes('Return only the JSON literal true or false')
      ? verdict
      : conversation.includes('Return only an array of strings')
        ? JSON.stringify([REPLY])
        : undefined
  const settings = async () => (await as('GET', `${ROUTE}?teamId=${teamId}`)).body as Json
  const decideWith = async (decision: Json) => {
    const { preferences } = await settings()
    const saved = await as('PUT', ROUTE, { teamId, preferences: { ...preferences, decision } })

    must(saved.status === 200, `the choice to be saved, got ${saved.text}`)
  }
  /** The Agent asks something in the chat; returns the suggestions and the requests they took. */
  const suggest = async () => {
    const mark = `ASK-${String(++asked)}`
    const post = { channelId: '{{channelId ([0-9a-f-]+)}}', text: `${mark} Which color?` }
    const posted = await as('POST', `/agent/conversations/${chat}/channel-messages`, {
      teamId,
      text: steps('Paint it blue', [
        tools
          ? dispatched('channel_post', { label: 'Ask', ...post })
          : { tool: 'channel_post', args: post },
        { text: 'ok' },
      ]),
    })

    must(posted.status < 300, `the post to be taken, got ${posted.text}`)
    let messageId = ''

    await until(
      `the question ${mark}`,
      async () => {
        const { messages } = (await as('GET', `/agent/conversations/${chat}?teamId=${teamId}`))
          .body as Json
        const found = (messages as Json[]).find((m) =>
          (m.parts as Json[]).some(({ text }) => String(text ?? '').startsWith(mark)),
        )

        messageId = String(found?.id ?? '')

        return Boolean(found)
      },
      60_000,
    )
    await agent.idle()
    const before = ai.requests.length
    const started = Date.now()
    const answer = await as('POST', ROUTE, { channelId: chat, messageId })

    must(answer.status === 200, `suggestions to be asked for, got ${answer.text}`)
    const took = ai.requests.slice(before)

    must(
      took.every(({ tools: offered }) => !offered.length),
      'no tool in a request for suggestions',
    )

    return {
      suggestions: (answer.body as Json).suggestions as string[],
      models: took.map(({ model }) => model).join(),
      ms: Date.now() - started,
    }
  }
  const expectIn = async (when: string, replies: string[], models: string) => {
    const { suggestions, models: used, ms } = await suggest()

    must(
      suggestions.join() === replies.join() && used === models,
      `${when}: ${replies.join() || 'nothing'} from ${models}, got ${suggestions.join()} from ${used} in ${String(ms)} ms`,
    )
    pass(`${when} (${String(ms)} ms)`)
  }

  await decideWith({ mode: 'chat' })
  await expectIn(
    'on the built-in AI, the check says yes and a reply is suggested',
    [REPLY],
    'first,first',
  )

  await local('/copy', { instanceId, models: (await go.offer()).models })
  await until('the pair in the report', async () => (await go.offer())?.ready)
  await go.moved('the move to Pi')
  tools = 'mcp__nuphos_tools__'
  await expectIn('on Pi, the model that answered checks and writes', [REPLY], 'first,first')
  verdict = 'false'
  await expectIn('on Pi, a no ends it there, with one request', [], 'first')
  verdict = 'true'
  const second = ((await settings()).models as Json[]).filter(({ model }) =>
    String(model).endsWith('/second'),
  )

  must(second.length === 1, `the second model of the key on Pi, got ${JSON.stringify(second)}`)
  const { runtimeId, model } = second[0]!

  await decideWith({ mode: 'model', runtimeId, model })
  await expectIn('on Pi, another model of the key checks', [REPLY], 'second,first')
  await decideWith({ mode: 'model', runtimeId: engine.id, model: 'second' })
  await expectIn('on Pi, a check chosen on the built-in AI goes on', [REPLY], 'second,first')
})
