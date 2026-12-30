// One turn per process. Only the host chooses a model, bridge and tool definitions.
import { Agent } from '@earendil-works/pi-agent-core'
import { createInitialSystemMessage, PI_AI_VERSION, toToolDeclaration } from '@earendil-works/pi-ai'
import { streamSimple as chat } from '@earendil-works/pi-ai/api/openai-completions'
import { streamSimple as messages } from '@earendil-works/pi-ai/api/anthropic-messages'
import { streamSimple as responses } from '@earendil-works/pi-ai/api/openai-responses'
import { OPENAI_MODELS } from '@earendil-works/pi-ai/providers/openai.models'

import { anthropicActions } from './anthropic-actions.mjs'
import { responsesContext } from './responses-context.mjs'
import { responsesEvents } from './responses-events.mjs'
import { responsesUsage } from './responses-usage.mjs'

const send = (message) => process.send(message)
const pending = new Map()

function call(name, args, id, hasFollowers) {
  return new Promise((resolve) => {
    pending.set(name, resolve)
    send({ kind: 'tool', name, args, id, hasFollowers })
  })
}

async function turn({ model, protocol, origin, tools, planTurn, topicScope }) {
  const official = protocol === 'openai-responses'
  const anthropic = protocol === 'anthropic-messages'

  if (!official && !anthropic && protocol !== 'openai-chat') throw new Error('Invalid protocol')
  const names = tools.map((tool) => tool.name)
  const chatTools = ['channel_read', 'channel_post', 'request_user_decision', 'update_self']
  const answerTools = ['answer_bot_topic_question']
  const scopedTools = {
    root: [...chatTools, ...answerTools],
    topic: ['send_bot_topic_note', 'cancel_bot_topic_question', 'request_user_decision'],
    answer: answerTools,
  }

  if (
    (topicScope !== undefined && !Object.hasOwn(scopedTools, topicScope)) ||
    (planTurn === 1 && (topicScope === 'topic' || topicScope === 'answer'))
  )
    throw new Error('Invalid tool scope')
  const allowed = topicScope === undefined ? chatTools : scopedTools[topicScope]

  if (planTurn === 1) allowed.push('plugin_propose')
  const fixture = topicScope === undefined && names.length === 1 && names[0] === 'list_projects'

  if (
    !fixture &&
    (new Set(names).size !== names.length || names.some((name) => !allowed.includes(name)))
  )
    throw new Error('Invalid tools')
  let ticket, contextBudget, usage
  let firstRequest = true
  const transport = official ? responses : anthropic ? messages : chat
  const route = official ? '/responses' : anthropic ? '/messages' : '/chat/completions'
  const catalog = official && Object.hasOwn(OPENAI_MODELS, model) ? OPENAI_MODELS[model] : undefined
  const localFetch = async (input, options) => {
    const url = new URL(input)

    if (url.origin !== origin || options.method !== 'POST') throw new Error('Invalid destination')
    if (anthropic && url.pathname === '/v1/messages') url.pathname = '/messages'
    if (url.pathname !== route) throw new Error('Invalid route')

    const canRetry = official && firstRequest
    firstRequest = false
    const sendRequest = (body) => {
      usage?.start()

      return fetch(url, { ...options, body, redirect: 'error' })
    }
    let response = await sendRequest(options.body)

    if (canRetry && response.headers.get('x-mexerica-image-rejected') === '1') {
      const retry = await contextBudget.retryWithoutImages(options.signal)

      if (retry) {
        await response.body?.cancel()
        response = await sendRequest(JSON.stringify(retry))
      }
    }

    usage?.dispatched(
      response.headers.get('x-model-call-id'),
      response.headers.get('x-model-call-dispatched-at'),
      model,
    )

    return response
  }
  const count = async (body, signal) => {
    const deadline = AbortSignal.timeout(15000)
    const response = await fetch(origin + '/responses/input_tokens', {
      method: 'POST',
      headers: { authorization: `Bearer ${ticket}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      redirect: 'error',
    })

    if (!response.ok) {
      await response.body?.cancel()
      throw new Error('Context count failed')
    }

    return response.json()
  }
  let terminal = false
  let invalidAction = false
  let pendingAction = false
  let followers = false
  const agent = new Agent({
    initialState: {
      model: {
        id: model,
        name: model,
        api: protocol === 'openai-chat' ? 'openai-completions' : protocol,
        provider: official ? 'openai' : 'mexerica-engine',
        input: official ? ['text', 'image'] : ['text'],
        baseUrl: origin,
        reasoning: catalog?.reasoning ?? false,
        ...(official && { thinkingLevelMap: { off: null } }),
        contextWindow: catalog?.contextWindow ?? (official ? 0 : 32000),
        maxTokens: Math.min(catalog?.maxTokens ?? 4000, 4000),
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      },
      tools: tools.map((tool) => ({
        ...tool,
        label: tool.name,
        async execute(id, args) {
          const proposal = tool.name === 'plugin_propose'

          if (proposal) terminal = true
          const result = await call(
            tool.name,
            args,
            official ? id.split('|')[0] : undefined,
            proposal ? followers : undefined,
          )

          return { content: [{ type: 'text', text: result }], details: {} }
        },
      })),
    },
    identity: { userAgent: { custom: 'Mexerica Engine' }, attribution: null },
    toolExecution: 'sequential',
    missingToolError: () => 'Use only the actions provided for this turn.',
    ...(planTurn === 1 && {
      beforeToolCall({ assistantMessage, toolCall }) {
        if (terminal) return { block: true, reason: 'The plan ended this turn.' }
        if (toolCall.name === 'plugin_propose') {
          const calls = assistantMessage.content.filter((part) => part.type === 'toolCall')

          followers =
            calls.at(-1)?.id !== toolCall.id ||
            calls.filter((part) => part.id === toolCall.id).length !== 1
        }
      },
      finishTurn: () => (terminal ? { action: 'end' } : undefined),
    }),
    streamFn: (selected, context, options) => {
      const verify = official && responsesEvents()

      return transport(selected, context, {
        ...options,
        fetch: localFetch,
        apiKey: ticket,
        maxRetries: 0,
        ...(anthropic && {
          onProviderStreamEvent: anthropicActions(
            agent.state.tools,
            () => {
              invalidAction = true
            },
            (open) => {
              pendingAction = open
            },
          ),
        }),
        ...(official && {
          onPayload: (payload) =>
            contextBudget.prepare(
              {
                ...payload,
                parallel_tool_calls: false,
                include: ['reasoning.encrypted_content'],
              },
              options?.signal,
            ),
          onProviderStreamEvent: (event) => {
            usage.observe(event)
            verify(event)
            contextBudget.observe(event)
          },
        }),
      })
    },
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
      },
    })
  })
  ticket = request.ticket
  if (!ticket) throw new Error('Missing local session')
  if (official) {
    if (typeof request.responses?.key !== 'string') throw new Error('Missing response scope')
    contextBudget = responsesContext({
      ...request.responses,
      window: selected.contextWindow,
      output: selected.maxTokens,
      count,
      supportsImages: catalog?.input.includes('image'),
    })
    usage = responsesUsage(undefined, (call) => send({ kind: 'modelCallUsage', call }))
  }
  const { prompt, history, systemPrompt } = request
  // Pi derives the prompt and tools from the transcript. Only this turn's verified
  // declarations and current instructions may be applied to restored messages.
  const initial = createInitialSystemMessage(systemPrompt, agent.state.tools.map(toToolDeclaration))
  const previous = (history ?? []).filter((entry) => entry.role !== 'system')
  agent.state.messages = initial ? [initial, ...previous] : previous
  process.on('message', ({ name, result, resourceUsage }) => {
    if (Number.isSafeInteger(resourceUsage)) {
      const { user, system } = process.cpuUsage()

      send({
        kind: 'resourceUsage',
        id: resourceUsage,
        cpu: (user + system) / 1000,
        elapsed: performance.now(),
        memory: process.memoryUsage.rss(),
      })

      return
    }
    pending.get(name)?.(result)
    pending.delete(name)
  })
  let tokens = 0
  agent.subscribe((event) => {
    if (
      planTurn === 1 &&
      !terminal &&
      (event.type === 'tool_execution_start' || event.type === 'tool_execution_end')
    )
      send({
        kind: 'planBoundary',
        name: event.toolName,
        started: event.type === 'tool_execution_start',
      })
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      tokens += event.message.usage.totalTokens
      usage?.finish(event.message.stopReason)
    }
    const part = event.assistantMessageEvent

    if (part?.type === 'text_delta') send({ kind: 'text', text: part.delta })
  })
  try {
    await agent.prompt(prompt)
  } catch (error) {
    if (!invalidAction && !pendingAction) throw error
  }
  const last = agent.state.messages.at(-1)

  if (invalidAction || pendingAction)
    return send({ kind: 'error', reason: 'invalid_claude_action' })
  if (!terminal && !['stop', 'length'].includes(last?.stopReason)) throw new Error('Turn failed')
  send({
    kind: 'done',
    history: agent.state.messages,
    tokens,
    ...(official && { checkpoint: contextBudget.checkpoint(), operations: usage.records() }),
    ...(official && { preparation: contextBudget.preparation() }),
  })
}

process.on('disconnect', () => process.exit(0))
process.once('message', (request) => {
  turn(request).catch(() => send({ kind: 'error' }))
})
send({ kind: 'ready', version: PI_AI_VERSION, executable: process.execPath, home: process.cwd() })
