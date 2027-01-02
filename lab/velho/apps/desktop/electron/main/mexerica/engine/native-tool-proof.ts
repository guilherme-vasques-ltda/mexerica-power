import { isDeepStrictEqual } from 'node:util'

import { containsProviderKey } from '../compatible-provider-response.ts'

import { postGemini } from './gemini-native-stream.ts'
import { GROK_RESPONSES_BASE, grokOutput, postGrokResponse } from './grok-responses-wire.ts'
import { nativeToolSample } from './tool-proof.ts'

type ProofTarget = {
  provider: 'xai' | 'google'
  model: string
  key: () => Promise<string | null>
  check: () => void
  signal: AbortSignal
}
type Verified = { reference: string; model: string; observedAt: string }
type Reply = { calls: readonly { name: string; args: unknown }[]; text: readonly string[] }

export async function proveNativeTool(
  target: ProofTarget,
  send = fetch,
): Promise<Verified | undefined> {
  const { provider, model, signal, check, key } = target
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
  const current = () => {
    deadline.throwIfAborted()
    check()
  }
  const sample = nativeToolSample()

  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(model)) return
  if (provider === 'google' && !/^gemini-[a-z0-9][a-z0-9.-]{0,100}$/u.test(model)) return
  current()
  const secret = await key()

  if (!secret) return
  current()
  let reference: string | undefined
  let reply: Reply
  const declaration = { name: sample.name, description: sample.description }

  if (provider === 'xai') {
    const body = JSON.stringify({
      model,
      input: [{ role: 'user', content: [{ type: 'input_text', text: sample.prompt }] }],
      tools: [{ type: 'function', ...declaration, parameters: sample.parameters }],
      max_output_tokens: 256,
      store: false,
    })

    if (containsProviderKey(body, secret)) return
    reply = grokOutput(
      await postGrokResponse({
        send: (url, options) => {
          current()
          if (url !== `${GROK_RESPONSES_BASE}/responses`) throw new Error('Invalid test route')

          return send(url, options)
        },
        now: Date.now,
        signal: deadline,
        body,
        model,
        key: secret,
        report: (usage) => {
          reference = usage.id
        },
      }),
    )
  } else {
    const result = await postGemini({
      transport: send,
      signal: deadline,
      url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
      key: secret,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: sample.prompt }] }],
        tools: [
          { functionDeclarations: [{ ...declaration, parametersJsonSchema: sample.parameters }] },
        ],
        generationConfig: { maxOutputTokens: 256 },
      }),
      check(returned) {
        current()
        if (returned !== undefined && returned !== model) throw new Error('Invalid test model')
      },
      dispatched: current,
      onUsage: (usage) => {
        reference = usage.id
      },
    })

    if (
      /^gemini-[34](?:[.-]|$)/u.test(model) &&
      !result.parts.find((part) => part.functionCall !== undefined)?.thoughtSignature
    )
      return
    reply = result
  }
  current()
  if ((await key()) !== secret) return
  current()
  const call = reply.calls[0]

  if (
    reference &&
    reply.calls.length === 1 &&
    call.name === sample.name &&
    isDeepStrictEqual(call.args, sample.args) &&
    reply.text.join('').trim() === sample.text
  )
    return { reference, model, observedAt: new Date().toISOString() }
}
