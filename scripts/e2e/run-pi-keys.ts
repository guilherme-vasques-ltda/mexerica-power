// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-keys.ts`. Connections made with a key
// through the app's own sign-in: the three formats, two accounts of one service, each Agent on its
// own key, the same work with approval on each, and an image on a model that takes one.
import { must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { keyModels, signInPi } from './pi-sign-in.ts'
import { until } from './processes.ts'
import { agentOn, attach, pass, PNG, prove, startPi } from './run-pi-common.ts'
import { startProvider } from './run-pi-provider.ts'

import type { Agent, Json } from './run-pi-common.ts'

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
  const MODELS = { openai: 'e2e-open', claude: 'e2e-claude', gemini: 'e2e-gemini' }
  const listed = () => keyModels(as, stack.teamId, runtimeId)
  const ids: string[] = []

  for (const { format, option, key } of CONNECTIONS) {
    await signInPi(as, stack.teamId, runtimeId, [
      `mexerica-new:${option}`,
      provider.address[format],
      key,
      MODELS[format],
    ])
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
