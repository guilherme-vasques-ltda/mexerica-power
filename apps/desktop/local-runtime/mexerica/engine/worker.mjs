// One turn per process. Only the host chooses a model, bridge and tool definitions.
import { Agent } from '@earendil-works/pi-agent-core'
import { createInitialSystemMessage, PI_AI_VERSION, toToolDeclaration } from '@earendil-works/pi-ai'
import { streamSimple as chat } from '@earendil-works/pi-ai/api/openai-completions'
import { streamSimple as messages } from '@earendil-works/pi-ai/api/anthropic-messages'

const send = (message) => process.send(message)
const pending = new Map()

function call(name, args) {
  return new Promise((resolve) => {
    pending.set(name, resolve)
    send({ kind: 'tool', name, args })
  })
}

async function turn({ model, protocol, origin, tools, workspaceHash }) {
  if (protocol !== 'openai-chat' && protocol !== 'anthropic-messages')
    throw new Error('Invalid protocol')
  const names = tools.map((tool) => tool.name)
  const chatTools = ['channel_read', 'channel_post', 'request_user_decision', 'update_self']
  const fixture = names.length === 1 && names[0] === 'list_projects'

  if (workspaceHash !== undefined) {
    if (
      process.env.PI_OFFLINE !== '1' ||
      !/^[a-f0-9]{64}$/u.test(workspaceHash) ||
      ![
        'local_cua',
        'list_resources,call_connector,read_skill,run_skill_script',
        'read,ls,find,grep',
        'read,ls,find,grep,edit,write',
        'read,ls,find,grep,edit,write,bash',
      ].some((allowed) => JSON.stringify(names) === JSON.stringify(allowed.split(',')))
    )
      throw new Error('Invalid workspace')
  } else if (
    !fixture &&
    (new Set(names).size !== names.length || names.some((name) => !chatTools.includes(name)))
  )
    throw new Error('Invalid tools')
  let ticket
  const anthropic = protocol === 'anthropic-messages'
  const transport = anthropic ? messages : chat
  const localFetch = (input, options) => {
    const url = new URL(input)

    if (url.origin !== origin || options.method !== 'POST') throw new Error('Invalid destination')
    if (anthropic && url.pathname === '/v1/messages') url.pathname = '/messages'
    if (url.pathname !== (anthropic ? '/messages' : '/chat/completions'))
      throw new Error('Invalid route')

    return fetch(url, { ...options, redirect: 'error' })
  }
  const agent = new Agent({
    initialState: {
      model: {
        id: model,
        name: model,
        api: anthropic ? 'anthropic-messages' : 'openai-completions',
        provider: 'mexerica-engine',
        input: ['text'],
        baseUrl: origin,
        reasoning: false,
        contextWindow: 32000,
        maxTokens: 4000,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      },
      tools: tools.map((tool) => ({
        ...tool,
        label: tool.name,
        execute: async (_id, args) => ({
          content: [{ type: 'text', text: await call(tool.name, args) }],
          details: {},
        }),
      })),
    },
    identity: { userAgent: { custom: 'Mexerica Engine' }, attribution: null },
    toolExecution: 'sequential',
    streamFn: (selected, context, options) =>
      transport(selected, context, {
        ...options,
        fetch: localFetch,
        apiKey: ticket,
        maxRetries: 0,
      }),
  })

  const selected = agent.state.model
  const request = await new Promise((resolve) => {
    process.once('message', resolve)
    send({
      kind: 'settings',
      settings: {
        provider: selected.provider,
        model: selected.id,
        baseUrl: selected.baseUrl,
        api: selected.api,
        tools: agent.state.tools.map((tool) => tool.name),
        ...(workspaceHash && { workspaceHash, definitions: tools }),
      },
    })
  })
  ticket = request.ticket
  if (!ticket) throw new Error('Missing local session')
  const { prompt, history, systemPrompt } = request
  // Pi derives the prompt and tools from the transcript. Only this turn's verified
  // declarations and current instructions may be applied to restored messages.
  const initial = createInitialSystemMessage(systemPrompt, agent.state.tools.map(toToolDeclaration))
  const previous = (history ?? []).filter((entry) => entry.role !== 'system')
  agent.state.messages = initial ? [initial, ...previous] : previous
  process.on('message', ({ name, result }) => {
    pending.get(name)?.(result)
    pending.delete(name)
  })
  let tokens = 0
  agent.subscribe((event) => {
    if (event.type === 'message_end' && event.message.role === 'assistant')
      tokens += event.message.usage.totalTokens
    const part = event.assistantMessageEvent

    if (part?.type === 'text_delta') send({ kind: 'text', text: part.delta })
  })
  await agent.prompt(prompt)
  const last = agent.state.messages.at(-1)

  if (!['stop', 'length'].includes(last?.stopReason)) throw new Error('Turn failed')
  send({ kind: 'done', history: agent.state.messages, tokens })
}

process.on('disconnect', () => process.exit(0))
process.once('message', (request) => {
  turn(request).catch(() => send({ kind: 'error' }))
})
send({ kind: 'ready', version: PI_AI_VERSION, executable: process.execPath, home: process.cwd() })
