// One turn per process. Only the host chooses a model, bridge and tool definitions.
import { Agent } from '@earendil-works/pi-agent-core'
import { createInitialSystemMessage, PI_AI_VERSION, toToolDeclaration } from '@earendil-works/pi-ai'
import { streamSimple as chat } from '@earendil-works/pi-ai/api/openai-completions'
import { streamSimple as messages } from '@earendil-works/pi-ai/api/anthropic-messages'
import { streamSimple as responses } from '@earendil-works/pi-ai/api/openai-responses'
import { OPENAI_MODELS } from '@earendil-works/pi-ai/providers/openai.models'

import { responsesContext } from './responses-context.mjs'
import { responsesUsage } from './responses-usage.mjs'

const send = (message) => process.send(message)
const pending = new Map()

function call(name, args, id) {
  return new Promise((resolve) => {
    pending.set(name, resolve)
    send({ kind: 'tool', name, args, id })
  })
}

function completedCall(item) {
  if (
    typeof item.call_id !== 'string' ||
    !/^call_[A-Za-z0-9_-]{1,59}$/u.test(item.call_id) ||
    typeof item.id !== 'string' ||
    !/^fc_[A-Za-z0-9_-]{1,61}$/u.test(item.id) ||
    (item.status !== undefined && item.status !== 'completed') ||
    typeof item.arguments !== 'string'
  )
    throw new Error('Invalid function call')
  const args = JSON.parse(item.arguments)

  if (!args || typeof args !== 'object' || Array.isArray(args))
    throw new Error('Invalid function arguments')

  return JSON.stringify([item.id, item.name, item.arguments])
}

function responsesEvents() {
  const calls = new Map()
  const compactions = new Map()
  const slots = new Map()
  const finished = new Set()
  let completed = false

  return (event) => {
    if (completed) throw new Error('Event after response completed')
    if (event.type === 'response.output_item.added') {
      if (slots.has(event.output_index)) throw new Error('Duplicate response item')
      slots.set(event.output_index, event.item)
    }
    if (event.type === 'response.output_item.done') {
      const { item, output_index: index } = event
      const started = slots.get(index)

      if (!started || started.type !== item.type || started.id !== item.id || finished.has(index))
        throw new Error('Unmatched response item')
      finished.add(index)
      if (item.type === 'function_call') {
        const id = item.call_id

        if (started.call_id !== id || started.name !== item.name || calls.has(id))
          throw new Error('Conflicting function call')
        calls.set(id, completedCall(item))
      }
      if (item.type === 'compaction') {
        if (
          index !== 0 ||
          typeof item.id !== 'string' ||
          !/^cmp_[A-Za-z0-9_-]{1,60}$/u.test(item.id) ||
          typeof item.encrypted_content !== 'string' ||
          !item.encrypted_content
        )
          throw new Error('Invalid compaction item')
        compactions.set(index, item.encrypted_content)
      }
    }
    if (event.type === 'response.incomplete') throw new Error('Incomplete response')
    if (event.type !== 'response.completed') return
    const { status, output } = event.response

    if (
      status !== 'completed' ||
      !Array.isArray(output) ||
      finished.size !== output.length ||
      slots.size !== output.length
    )
      throw new Error('Invalid final response')
    const seen = new Set()
    let refused = false

    for (const [index, item] of output.entries()) {
      if (slots.get(index)?.id !== item.id || slots.get(index)?.type !== item.type)
        throw new Error('Unconfirmed response item')
      if (item.type === 'message') {
        refused ||= item.content.some((part) => part.type === 'refusal')
      } else if (item.type === 'function_call') {
        const id = item.call_id

        if (seen.has(id) || calls.get(id) !== completedCall(item))
          throw new Error('Unconfirmed function call')
        seen.add(id)
      } else if (item.type === 'compaction') {
        if (compactions.get(index) !== item.encrypted_content)
          throw new Error('Unconfirmed compaction item')
      } else if (item.type !== 'reasoning') {
        throw new Error('Unexpected response item')
      }
    }
    if (seen.size !== calls.size || (refused && seen.size > 0))
      throw new Error('Unexpected function call')
    completed = true
  }
}

async function turn({ model, protocol, origin, tools }) {
  const official = protocol === 'openai-responses'
  const anthropic = protocol === 'anthropic-messages'

  if (!official && !anthropic && protocol !== 'openai-chat') throw new Error('Invalid protocol')
  const names = tools.map((tool) => tool.name)
  const chatTools = ['channel_read', 'channel_post', 'request_user_decision', 'update_self']
  const fixture = names.length === 1 && names[0] === 'list_projects'

  if (
    !fixture &&
    (new Set(names).size !== names.length || names.some((name) => !chatTools.includes(name)))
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
        execute: async (id, args) => ({
          content: [
            {
              type: 'text',
              text: await call(tool.name, args, official ? id.split('|')[0] : undefined),
            },
          ],
          details: {},
        }),
      })),
    },
    identity: { userAgent: { custom: 'Mexerica Engine' }, attribution: null },
    toolExecution: 'sequential',
    streamFn: (selected, context, options) => {
      const verify = official && responsesEvents()

      return transport(selected, context, {
        ...options,
        fetch: localFetch,
        apiKey: ticket,
        maxRetries: 0,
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
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      tokens += event.message.usage.totalTokens
      usage?.finish(event.message.stopReason)
    }
    const part = event.assistantMessageEvent

    if (part?.type === 'text_delta') send({ kind: 'text', text: part.delta })
  })
  await agent.prompt(prompt)
  const last = agent.state.messages.at(-1)

  if (!['stop', 'length'].includes(last?.stopReason)) throw new Error('Turn failed')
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
