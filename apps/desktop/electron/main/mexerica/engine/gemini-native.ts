import { randomUUID } from 'node:crypto'

import { validateToolSchema } from '../../../../shared/mexerica/model-profile/tool-schema.ts'

import { GEMINI_NATIVE_REVISION, geminiAccess } from './gemini-native-access.ts'
import { functionName, geminiFailure, readGeminiStream } from './gemini-native-stream.ts'
import { geminiUsage } from './gemini-native-usage.ts'
import { TOOL_EXCHANGE_VERSION } from './tool-exchange-contract.ts'
import { validOutput } from './tool-exchange-record.ts'

import type { ModelIdentity } from '../../../../shared/mexerica/model-profile/index.ts'
import type { GeminiAccess } from './gemini-native-access.ts'
import type { GeminiCall, GeminiPart } from './gemini-native-stream.ts'
import type { GeminiPostUsage } from './gemini-native-usage.ts'
import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { ToolOutcome } from './tool-exchange-contract.ts'

type NativeRun = Parameters<NativeToolAdapter['run']>[0]
type Contents = { role: 'user' | 'model'; parts: readonly GeminiPart[] }[]

export type GeminiNativeOptions = Readonly<{
  model: string
  access: (identity: ModelIdentity) => GeminiAccess | null
  content?: 'verified-public'
  tools: NativeToolAdapter['tools']
  authorizeTool: NativeToolAdapter['authorizeTool']
  approval?: NativeToolAdapter['approval']
  transport: typeof fetch
  onUsage?: (result: GeminiPostUsage) => void
}>

const official = 'https://generativelanguage.googleapis.com'
const maxPosts = 8
const maxCalls = 16

function target(model: string, baseUrl: string) {
  const base = new URL(baseUrl)

  if (
    base.origin !== official ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !['/', '/v1beta', '/v1beta/', '/v1beta/openai', '/v1beta/openai/'].includes(base.pathname)
  )
    throw geminiFailure()

  return `${official}/v1beta/models/${model}:streamGenerateContent?alt=sse`
}

function declarations(tools: NativeToolAdapter['tools']) {
  const names = new Set<string>()

  if (tools.length > 64) throw geminiFailure()

  return tools.map(({ definition }) => {
    const { name, inputSchema } = definition

    if (
      names.has(name) ||
      !functionName(name) ||
      !validOutput(definition) ||
      validateToolSchema(inputSchema, {}, 'object') === 'invalid-schema'
    )
      throw geminiFailure()
    names.add(name)

    return { name, parametersJsonSchema: inputSchema }
  })
}

const requestBody = (contents: Contents, tools: ReturnType<typeof declarations>, system?: string) =>
  JSON.stringify({
    contents,
    ...(system && { systemInstruction: { parts: [{ text: system }] } }),
    ...(tools.length > 0 && {
      tools: [{ functionDeclarations: tools }],
      toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
    }),
  })

function prepareCalls(exchange: NativeRun['exchange'], calls: GeminiCall[], previous: Set<string>) {
  if (calls.length > maxCalls) throw geminiFailure()

  return calls.map(({ id, name, args }) => {
    if (id !== undefined) {
      if (previous.has(id)) throw geminiFailure()
      previous.add(id)
    }

    return { id, dispatch: exchange.prepare(randomUUID(), name, args) }
  })
}

function functionResponse(result: ToolOutcome) {
  if (result.outcome === 'returned') return { output: result.value }
  if (result.outcome === 'refused') return { error: 'refused' }

  throw geminiFailure()
}

async function runCalls(run: NativeRun, calls: GeminiCall[], seen: Set<string>, check: () => void) {
  const parts: GeminiPart[] = []

  for (const { id, dispatch } of prepareCalls(run.exchange, calls, seen)) {
    if (!(await run.connection.key())) throw geminiFailure()
    check()
    const response = functionResponse(await run.exchange.dispatch(dispatch))

    parts.push({
      functionResponse: { name: dispatch.name, ...(id !== undefined && { id }), response },
    })
  }

  return parts
}

function reportUsage(onUsage: GeminiNativeOptions['onUsage'], result: GeminiPostUsage) {
  try {
    void Promise.resolve(onUsage?.(result)).catch(() => null)
  } catch {
    return
  }
}

async function postGemini(
  input: Readonly<{
    options: GeminiNativeOptions
    run: NativeRun
    url: string
    body: string
    check: (returned?: string) => void
    dispatched: () => void
  }>,
) {
  const {
    options,
    run: { connection, request, signal },
    url,
    body,
    check,
    dispatched,
  } = input
  const key = await connection.key()

  check()
  if (!key) throw geminiFailure()
  const id = randomUUID()
  const dispatchedAt = Date.now()
  let modelId: string | undefined
  let outcome: GeminiPostUsage['outcome'] = 'failed'
  let usage: ReturnType<typeof geminiUsage> = {}

  try {
    dispatched()
    const response = await options.transport(url, {
      method: 'POST',
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        accept: 'text/event-stream',
        'content-type': 'application/json',
        'x-goog-api-key': key,
      },
      body,
    })

    if (!response.ok) {
      void response.body?.cancel().catch(() => null)
      throw geminiFailure()
    }
    const result = await readGeminiStream(response, signal, {
      current: () => check(modelId),
      model: (returned) => {
        modelId = returned
        check(returned)
      },
      text: request.text,
    })

    check(modelId)
    usage = geminiUsage(result.usage)
    outcome = result.complete ? 'completed' : 'incomplete'
    if (!result.complete) throw geminiFailure()

    return { parts: result.parts, calls: result.calls, modelId }
  } finally {
    reportUsage(options.onUsage, {
      id,
      route: 'google-generate-content',
      dispatchedAt,
      ...(modelId !== undefined && { modelId }),
      outcome: signal.aborted ? 'cancelled' : outcome,
      ...usage,
    })
  }
}

function dispose(exchange: NativeRun['exchange']) {
  try {
    exchange.close()
  } catch {
    return
  }
}

function validateSignatures(model: string, parts: readonly GeminiPart[]) {
  if (!/^gemini-[34](?:[.-]|$)/u.test(model)) return
  const signature = parts.find((part) => part.functionCall !== undefined)?.thoughtSignature

  if (typeof signature !== 'string' || !signature.length) throw geminiFailure()
}

export function createGeminiNativeTurn(input: GeminiNativeOptions) {
  const options = { ...input }
  const { model } = options
  const tools = options.tools.map(({ definition, run }) => ({
    definition: structuredClone(definition),
    run,
  }))
  const declared = declarations(tools)
  const authority = geminiAccess(
    { model, access: options.access, content: options.content },
    tools.length > 0,
  )
  let used = false
  let sent = false
  let returnedModel: string | undefined
  let systemInstruction: boolean | undefined

  if (!/^gemini-[a-z0-9][a-z0-9.-]{0,100}$/u.test(model)) throw geminiFailure()
  const adapter: NativeToolAdapter = {
    id: 'google-generate-content',
    revision: GEMINI_NATIVE_REVISION,
    peerVersion: TOOL_EXCHANGE_VERSION,
    tools,
    authority: () => authority(returnedModel, systemInstruction),
    authorizeTool: (definition, key) => options.authorizeTool(structuredClone(definition), key),
    approval: options.approval,
    async run(run) {
      const { connection, exchange, request, signal } = run
      const check = (returned?: string) => {
        signal.throwIfAborted()
        if (
          (returned && returnedModel && returned !== returnedModel) ||
          !authority(returned ?? returnedModel, systemInstruction) ||
          tools.some(({ definition }) => !adapter.authorizeTool(definition))
        )
          throw geminiFailure()
      }

      try {
        if (used || connection.model !== model) throw geminiFailure()
        used = true
        systemInstruction = Boolean(request.systemPrompt)
        check()
        const url = target(model, connection.baseUrl)
        const contents: Contents = [{ role: 'user', parts: [{ text: request.prompt }] }]
        const seen = new Set<string>()

        for (let index = 0; index < maxPosts; index++) {
          const result = await postGemini({
            options,
            run,
            url,
            body: requestBody(contents, declared, request.systemPrompt),
            check,
            dispatched: () => {
              sent = true
            },
          })

          returnedModel = result.modelId
          if (!result.calls.length) return
          if (index === maxPosts - 1) throw geminiFailure()
          validateSignatures(returnedModel ?? model, result.parts)
          const parts = await runCalls(run, result.calls, seen, () => check(returnedModel))

          contents.push({ role: 'model', parts: result.parts }, { role: 'user', parts })
        }
      } catch {
        throw geminiFailure()
      } finally {
        dispose(exchange)
      }
    },
  }

  return { adapter, hasDispatched: () => sent }
}
