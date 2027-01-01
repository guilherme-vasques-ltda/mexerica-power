// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-keys.ts`. Connections made with a key
// through the app's own sign-in: the three formats, two accounts of one service, each Agent on its
// own key, the same work with approval on each, and an image on a model that takes one.
import { must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { until } from './processes.ts'
import { agentOn, attach, pass, prove, startPi } from './run-pi-common.ts'
import { startProvider } from './run-pi-provider.ts'

import type { Agent, Json } from './run-pi-common.ts'

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const CONNECTIONS = [
  { format: 'openai', option: 'openai-chat', key: 'e2e-openai-first-key' },
  { format: 'openai', option: 'openai-chat', key: 'e2e-openai-second-key' },
  { format: 'claude', option: 'anthropic-messages', key: 'e2e-claude-key' },
  { format: 'gemini', option: 'google', key: 'e2e-gemini-key' },
] as const

await prove(async () => {
  const { stack, computer, as } = await startPi()
  const provider = await startProvider(
    {
      openai: [CONNECTIONS[0].key, CONNECTIONS[1].key],
      claude: [CONNECTIONS[2].key],
      gemini: [CONNECTIONS[3].key],
    },
    { openai: 'e2e-open', claude: 'e2e-claude', gemini: 'e2e-gemini' },
  )
  const added = await as('POST', `/agent/devices/${computer.deviceId}/agents`, {
    teamId: stack.teamId,
    provider: 'pi',
    label: 'Pi with keys',
  })

  must(added.status === 201, `Pi to be added, got ${added.text}`)
  const runtimeId = String((added.body as Json).runtimeId)
  const login = `/teams/${stack.teamId}/agent-runtimes/${runtimeId}/login`

  /** Answers the sign-in's questions in order, as a person does in its dialog. */
  async function signIn(answers: string[]) {
    const started = await as('POST', login)

    must(started.status === 202, `the sign-in to start, got ${started.text}`)
    const { attemptId } = started.body as Json
    let last = ''
    let given = 0

    await until(
      'the sign-in to connect',
      async () => {
        const doc = (await as('GET', login)).body as Json

        if (doc.state === 'failed') throw new Error(`failed: ${JSON.stringify(doc)}`)
        if (doc.state === 'connected') return true
        const step = JSON.stringify(doc.step ?? null)

        if (!doc.step || doc.codeSubmitted || step === last) return false
        last = step
        const sent = await as('POST', `${login}/code`, { attemptId, code: answers[given++] })

        must(sent.status === 200, `the answer to be taken, got ${sent.text} for ${step}`)

        return false
      },
      120_000,
    )
  }
  const MODELS = { openai: 'e2e-open', claude: 'e2e-claude', gemini: 'e2e-gemini' }
  const listed = async () =>
    (
      ((await as('GET', `/teams/${stack.teamId}/agent-runtimes/${runtimeId}/models`)).body as Json)
        .models as Json[]
    )
      .map((model) => String(model.id))
      .filter((id) => id.startsWith('key-'))
  const ids: string[] = []

  for (const { format, option, key } of CONNECTIONS) {
    await signIn([`mexerica-new:${option}`, provider.address[format], key, MODELS[format]])
    await until(
      `the ${format} connection’s model to be listed`,
      async () => (await listed()).length === ids.length + 1,
    )
    ids.push((await listed()).find((id) => !ids.includes(id))!)
  }
  pass('four connections by key, two of one service, are listed side by side')

  const agents: Agent[] = []

  for (const [index, { format, key }] of CONNECTIONS.entries()) {
    const agent = await agentOn(stack, runtimeId, { title: `Agent ${String(index)}` })
    const chosen = await as(
      'PATCH',
      `/agent/conversations/${agent.sessionId}/model-config?${agent.team}`,
      { configId: 'model', value: ids[index] },
    )

    must(chosen.status === 200, `the model to be chosen, got ${chosen.text}`)
    agents.push(agent)
    const before = provider.asked.length
    const file = `proof-${String(index)}.txt`
    const work = await agent.turn('Work', [
      { tool: 'write', args: { path: file, content: 'made-by-pi\n' }, usage: [100, 0, 10] },
      {
        tool: 'edit',
        args: { path: file, edits: [{ oldText: 'made-by-pi', newText: 'edited-by-pi' }] },
        usage: [200, 50, 20],
      },
      { tool: 'read', args: { path: file }, usage: [300, 100, 30] },
      { tool: 'bash', args: { command: `cat ${file} ${file} > twice-${file}` } },
    ])
    const turn = provider.asked.slice(before)

    must(work.cards.length === 3, `3 cards (write, edit, run), got ${String(work.cards.length)}`)
    must(
      turn.length === 5 && turn.every((a) => a.key === key && a.format === format),
      `5 requests with this connection’s key, got ${JSON.stringify(turn.map((a) => [a.format, a.key]))}`,
    )
    const written = await as('GET', `/agent/conversations/${agent.sessionId}?${agent.team}`)

    must(!written.text.includes(key), 'the key never to reach the conversation')
    pass(`${format} (${ids[index]!}): read, edit and run with approval, only with its own key`)
  }
  // Use per answer, from the runtime's own record of the turn.
  const rows = mongo(
    stack,
    `return db.collection('agent_token_usage').find({ sessionId: args, kind: 'step_total' }).toArray()`,
    agents[2]!.sessionId,
  ) as Json[]

  must(rows.length === 1, `one record of the turn, got ${JSON.stringify(rows)}`)
  const { provider: runtime, modelId, tokens } = rows[0]!

  must(
    runtime === 'pi' &&
      modelId === ids[2] &&
      tokens.inputTokens === 800 &&
      tokens.cachedInputTokens === 150 &&
      tokens.outputTokens === 80,
    `the turn’s model and the sum of its five answers, got ${JSON.stringify(rows[0])}`,
  )
  pass('the use of a turn is kept with its model and the tokens of every answer')

  const image = await attach(stack, 'photo.png', Buffer.from(PNG, 'base64'), 'image/png')
  const before = provider.asked.length
  const seen = await agents[0]!.turn(
    'See the image',
    [{ tool: 'read', args: { path: '{{file://(/[^\\s"<>)]*photo\\.png)}}' } }],
    { parts: [image] },
  )
  const saw = JSON.stringify(provider.asked.slice(before).at(-1)?.body.messages)

  must(seen.cards.length === 0, 'no card to open the person’s own file')
  must(saw.includes(PNG), `the image itself in the request, got ${saw.slice(-900)}`)
  pass('an attached image is opened by a model that takes images, on a connection by key')
})
