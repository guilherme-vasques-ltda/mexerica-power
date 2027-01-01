// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-round-trip.ts`. An Agent with a long
// history goes from the built-in AI to Pi, back, and to Pi again. After each move it counts what the
// person sees, what the model is sent, the files, the connector's calls and an open question.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { dispatched, steps } from './mexerica-ai-steps.ts'
import { mongo } from './database.ts'
import { ordersConnector } from './orders-connector.ts'
import { KEY, startMove } from './pi-move-setup.ts'
import { until } from './processes.ts'
import { agentOn, count, pass, prove } from './run-pi-common.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Json } from './run-pi-common.ts'

const RULE = 'AGENT-RULE-ONE'
const LONG = Number(process.env.LONG ?? 45)
const FACT = 'The code word is LIME-FIVE.'
const FILLER = 'tangerine '.repeat(80)
const shown = (message: Json) =>
  (message.parts as Json[]).map(({ text }) => String(text ?? '')).join('')
const numbered = (at: number) => String(at).padStart(3, '0')

await prove(async () => {
  const { ai, stack, as, owner, computer, local, runtime, instanceId, engine, botId, ...go } =
    await startMove()
  const { teamId } = stack
  const agent = await agentOn(stack, engine.id, { id: botId })
  const workspace = join(computer.home, '.nuphos-agent', 'users', owner, 'workspace')
  const sayings: string[] = []
  const answers: string[] = []

  const chat = String(((await as('POST', '/agent/channels', { teamId })).body as Json).sessionId)
  const joined = await as('POST', `/agent/conversations/${chat}/agents`, {
    teamId,
    sessionId: botId,
  })

  must(joined.status < 300, `the Agent to join its chat, got ${joined.text}`)
  const seen = async () =>
    (await as('GET', `/agent/conversations/${chat}?teamId=${teamId}`)).body.messages as Json[]
  let tools = ''
  /** One post of the person's and the Agent's answer in the chat, each with a mark no other has. */
  const turn = async (list: Step[] = [], more = '') => {
    const at = numbered(sayings.length + 1)
    const before = ai.requests.length

    sayings.push(`MSG-${at}`)
    answers.push(`ANS-${at}`)
    const reply = { channelId: '{{channelId ([0-9a-f-]+)}}', text: `ANS-${at}` }
    const answer = tools
      ? dispatched('channel_post', { label: 'Reply', ...reply })
      : { tool: 'channel_post', args: reply }
    const posted = await as('POST', `/agent/conversations/${chat}/channel-messages`, {
      teamId,
      text: steps(`MSG-${at} ${more}`, [...list, answer, { text: 'ok' }]),
    })

    must(posted.status < 300, `the post to be taken, got ${posted.text}`)
    await until(
      `the answer ANS-${at}`,
      async () => (await seen()).some((m) => shown(m).startsWith(`ANS-${at}`)),
      30_000,
    )
    await agent.idle()

    return ai.requests.slice(before)
  }
  /** Nothing the person had is gone, and nothing is there twice. */
  const whole = async (when: string) => {
    const messages = await seen()

    for (const mark of [...sayings, ...answers]) {
      const found = messages.filter((m) => shown(m).startsWith(mark)).length

      must(found === 1, `${mark} once ${when}, got ${String(found)}`)
    }
    console.log(`${when}: ${String(messages.length)} messages, none gone and none twice`)
  }
  /** What the model is sent in the first turn after a move. */
  const carried = (when: string, [first]: Json[]) => {
    const marks = sayings.slice(0, -1).filter((mark) => count(first.messages, mark) > 0)
    const twice = sayings.filter((mark) => count(first.messages, mark) > 1)

    must(count(first.messages, RULE) === 1, `the instructions once ${when}`)
    must(!twice.length, `no message twice to the model ${when}, got ${twice.join()}`)
    must(marks.at(-1) === sayings.at(-2), `the latest message to reach the model ${when}`)
    const sent = JSON.stringify(first.messages)
    const unheard = marks.filter((mark) => {
      const call = String.raw`\[tool \w*(?:channel_post|nuphos_tool) [^\]]*`
      const said = new RegExp(`${call}${mark.replace('MSG', 'ANS')}`, 'gu')

      return sent.match(said)?.length !== 1
    })

    must(!unheard.length, `each answer once to the model ${when}, not so after ${unheard.join()}`)
    must(first.key === `Bearer ${KEY}` && first.model === 'first', `the same key and model ${when}`)
    console.log(
      `${when}: the model is sent ${String(marks.length)} of ${String(sayings.length - 1)} earlier messages, from ${marks[0]}`,
    )
  }
  const openQuestions = async () =>
    (((await agent.read()).inputRequests as Json[] | undefined) ?? []).filter(
      ({ status }) => status === 'open',
    )
  /** A question holds the Agent where it is until the person answers, and the answer arrives once. */
  const openQuestion = async (when: string, choice: string) => {
    const [asked, ...others] = await openQuestions()

    must(
      asked && !others.length,
      `one open question ${when}, got ${JSON.stringify([asked, others])}`,
    )
    const held = await go.move()

    must(
      held.status === 409 && (held.body as Json).error?.code === 'conversation_busy',
      `no move with a question open ${when}, got ${held.text}`,
    )
    must((await openQuestions()).length === 1, `the question still open ${when}`)
    const before = ai.requests.length
    const taken = await as(
      'POST',
      `/agent/conversations/${botId}/decisions/${String(asked.id)}/answer?teamId=${teamId}`,
      { choices: [choice] },
    )

    must(taken.status < 300, `the answer to be taken ${when}, got ${taken.text}`)
    await until('the answer to reach the model', async () => ai.requests.length > before, 60_000)
    await agent.idle()
    must(!(await openQuestions()).length, `no question left open ${when}`)
    const heard = ai.requests
      .slice(before)
      .filter((r) =>
        JSON.stringify(r.messages.findLast(({ role }) => role === 'user')).includes(choice),
      )

    must(heard.length === 1, `the answer to reach the model once ${when}, got ${heard.length}`)
  }

  const ruled = await as('PATCH', `/agent/conversations/${botId}/instructions`, {
    teamId,
    instructions: RULE,
  })

  must(ruled.status === 200, `the instructions to be saved, got ${ruled.text}`)
  while (sayings.length < LONG)
    await turn([], sayings.length + 1 === Math.min(5, LONG) ? `${FACT} ${FILLER}` : FILLER)
  const before = ai.requests.at(-1)!

  must(count(before.messages, FACT) === 1, 'the built-in AI to be sent what message 5 said')
  console.log(
    `on the built-in AI the model is sent ${String(sayings.filter((mark) => count(before.messages, mark)).length)} of ${String(LONG)} messages`,
  )
  await whole('on the built-in AI')
  await local('/copy', { instanceId, models: (await go.offer()).models })
  await until('the pair in the report', async () => (await go.offer())?.ready)
  await go.moved('the move to Pi')
  tools = 'mcp__nuphos_tools__'
  await whole('after the move to Pi')
  const question = await turn([], 'What is the code word?')

  must(count(question[0]!.messages, FACT) === 1, 'Pi to be sent what message 5 said')
  carried('on Pi', question)
  pass('asked about message 5, Pi is sent what it said, as the built-in AI was')
  const orders = await ordersConnector()
  const added = await as('POST', `/teams/${teamId}/mcp-servers`, {
    name: 'orders',
    url: orders.url,
  })

  must(added.status === 201, `the connector to be added, got ${added.text}`)
  const granted = await as('PATCH', `/agent/conversations/${botId}/credentials`, {
    teamId,
    credentialAccess: { mcpServerIds: [String((added.body as Json).mcpServer.id)] },
  })

  must(granted.status === 200, `the connector to be granted, got ${granted.text}`)
  const file = join(workspace, 'round-trip.txt')
  const order = [{ tool: 'mcp__orders__find_order', args: { number: '42' } }]

  await turn([
    { tool: 'write', args: { path: 'round-trip.txt', content: 'FIRST-LINE\n' } },
    ...order,
  ])
  must(existsSync(file) && orders.calls.length === 1, 'the file and one call to the connector')
  await turn([
    {
      tool: `${tools}request_user_decision`,
      args: {
        label: 'Ask',
        question: 'Which color?',
        body: 'Pick one.',
        category: 'preference',
        options: ['PI-GREEN', 'None'],
      },
    },
  ])
  const [earlier] = mongo(
    stack,
    `return (await db.collection('agent_conversations').findOne({ sessionId: args })).inputRequests ?? []`,
    botId,
  ) as Json[]

  await openQuestion('on Pi', 'PI-GREEN')
  await whole('after files, a connector and a question on Pi')
  pass('a question holds the move until it is answered, and the answer arrives once')
  pass('the Agent goes to Pi with its history, instructions, key and model, and works there')

  await go.moved('the way back')
  tools = ''
  must((await go.conversation()).runtimeId === engine.id, 'the Agent on the built-in AI')
  await whole('after the way back')
  const returned = await turn()

  carried('back on the built-in AI', returned)
  must(
    sayings.slice(0, -1).every((mark) => count(returned[0]!.messages, mark) === 1),
    'every earlier message once to the built-in AI',
  )
  must(count(returned[0]!.messages, FACT) === 1, 'the built-in AI to be sent what message 5 said')
  await turn([], FILLER)
  // The built-in AI cannot ask its owner today. One an older version left open holds the move as well.
  mongo(
    stack,
    `await db.collection('agent_conversations').updateOne(
       { sessionId: args.botId },
       { $push: { inputRequests: { ...args.earlier, id: args.id, options: ['OLD-BLUE', 'None'], createdAt: new Date() } } },
     )`,
    { botId, earlier, id: randomUUID() },
  )
  await openQuestion('on the built-in AI', 'OLD-BLUE')
  await whole('after an old question on the built-in AI')
  must(readFileSync(file, 'utf8') === 'FIRST-LINE\n', 'the file as it was')
  must(orders.calls.length === 1, 'no call to the connector again')
  pass('the Agent comes back with what was said on Pi, and its file and connector wait')

  await go.moved('the second move to Pi')
  tools = 'mcp__nuphos_tools__'
  must((await go.conversation()).runtimeId === (await runtime('pi'))!.id, 'the Agent on Pi')
  await whole('after the second move to Pi')
  carried('on Pi again', await turn())
  await turn([
    {
      tool: 'edit',
      args: {
        path: 'round-trip.txt',
        edits: [{ oldText: 'FIRST-LINE', newText: 'SECOND-LINE' }],
      },
    },
    ...order,
  ])
  must(readFileSync(file, 'utf8') === 'SECOND-LINE\n', 'the same file to be edited')
  must(orders.calls.length === 2, `the connector to need no new grant, got ${orders.calls.length}`)
  await whole('at the end')
  pass('the Agent goes to Pi a second time and goes on with its file and its connector')
  ai.close()
})
