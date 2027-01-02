import { randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { modelLimit } from '../../../../shared/mexerica/model-limits.ts'
import { compatibleHeaders, startCompatibleProviderBridge } from '../compatible-provider-bridge.ts'

import { fields } from './chat-tools.ts'

import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'

type Input = { baseUrl: string; protocol: CompatibleProtocol; apiKey: string; model: string }
type Outcome = 'ok' | 'key' | 'unreached' | 'api' | 'unsupported'

const name = 'confirm_sample'
const description = 'Return the sample code from the request.'
const parameters = {
  type: 'object',
  properties: { code: { type: 'string' } },
  required: ['code'],
  additionalProperties: false,
}

export function nativeToolSample() {
  const code = randomBytes(8).toString('hex')
  const text = `test-ok-${code}`

  return {
    name,
    description,
    parameters,
    args: { code },
    text,
    prompt: `Write exactly "${text}" as plain text, then call ${name} once with code "${code}". Do not call anything else.`,
  }
}

function request(input: Input, code: string) {
  const { protocol, baseUrl, model } = input
  const messages = [
    { role: 'user', content: `Call ${name} once with code "${code}" and nothing else.` },
  ]
  const body = { model, messages, stream: false }

  if (protocol === 'anthropic-messages')
    return { ...body, max_tokens: 128, tools: [{ name, description, input_schema: parameters }] }

  const limit =
    new URL(baseUrl).origin === 'https://api.openai.com'
      ? { max_completion_tokens: 128 }
      : { max_tokens: 128 }

  return {
    ...body,
    ...limit,
    ...(modelLimit(input, model) === 'no-reasoning' ? { reasoning_effort: 'none' } : {}),
    tools: [{ type: 'function', function: { name, description, parameters } }],
  }
}

function chatCall(reply: Record<string, unknown>, code: string) {
  if (!Array.isArray(reply.choices) || reply.choices.length !== 1) return false
  const choice = fields(reply.choices[0])
  const message = fields(choice.message)
  const calls = message.tool_calls

  if (message.role !== 'assistant' || choice.finish_reason !== 'tool_calls') return false
  if (!Array.isArray(calls) || calls.length !== 1) return false
  const call = fields(calls[0])
  const tool = fields(call.function)

  return (
    call.type === 'function' &&
    typeof call.id === 'string' &&
    Boolean(call.id.trim()) &&
    tool.name === name &&
    typeof tool.arguments === 'string' &&
    isDeepStrictEqual(JSON.parse(tool.arguments), { code })
  )
}

function messageCall(reply: Record<string, unknown>, code: string) {
  if (
    reply.role !== 'assistant' ||
    reply.stop_reason !== 'tool_use' ||
    !Array.isArray(reply.content)
  )
    return false
  const calls = reply.content.map(fields).filter((part) => part.type === 'tool_use')
  const call = calls[0]

  return (
    calls.length === 1 &&
    typeof call.id === 'string' &&
    Boolean(call.id.trim()) &&
    call.name === name &&
    isDeepStrictEqual(call.input, { code })
  )
}

function verify(protocol: CompatibleProtocol, value: unknown, code: string) {
  try {
    const reply = fields(value)

    if ('error' in reply) return false

    return protocol === 'anthropic-messages' ? messageCall(reply, code) : chatCall(reply, code)
  } catch {
    return false
  }
}

/** The caller obtains consent for one completion. Never dispatch a tool or send a result. */
export async function proveTool(input: Input, signal: AbortSignal): Promise<Outcome> {
  const { baseUrl, protocol, model, apiKey } = input
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
  let bridge: Awaited<ReturnType<typeof startCompatibleProviderBridge>> | undefined
  let used = false

  try {
    deadline.throwIfAborted()
    bridge = await startCompatibleProviderBridge({
      baseUrl,
      protocol,
      operation: 'tools',
      models: [model],
      key: () => {
        if (used || deadline.aborted) return Promise.resolve(null)
        used = true

        return Promise.resolve(apiKey)
      },
    })
    const code = randomBytes(8).toString('hex')
    const route = protocol === 'anthropic-messages' ? '/messages' : '/chat/completions'
    const response = await fetch(bridge.origin + route, {
      method: 'POST',
      headers: {
        ...compatibleHeaders(protocol, bridge.localSession()),
        'content-type': 'application/json',
      },
      body: JSON.stringify(request(input, code)),
      redirect: 'error',
      signal: deadline,
    })

    if (response.status === 401 || response.status === 403) return 'key'
    if (response.status === 502) return 'unreached'
    if (!response.ok || response.headers.get('content-type') !== 'application/json') return 'api'
    const answer: unknown = await response.json()

    deadline.throwIfAborted()

    return verify(protocol, answer, code) ? 'ok' : 'unsupported'
  } catch {
    return 'unreached'
  } finally {
    bridge?.close()
  }
}
