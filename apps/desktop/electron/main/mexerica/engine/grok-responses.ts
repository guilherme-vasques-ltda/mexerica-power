import { isDeepStrictEqual } from 'node:util'

import {
  publishedProfile,
  resolveCapability,
} from '../../../../shared/mexerica/model-profile/index.ts'
import { MAX_VISION_BYTES } from '../../../../shared/mexerica/vision-image.ts'
import { cleanVisionImage } from '../vision/image.ts'

import { replayGrokInput, revalidateReplay } from './grok-responses-tool-state.ts'
import {
  failed,
  GROK_RESPONSES_BASE,
  grokFunctions,
  grokOutput,
  postGrokResponse,
} from './grok-responses-wire.ts'
import { nativeOutputGuard, nativeVisibleGuard } from './native-output-guard.ts'

import type {
  CapabilityInput,
  ObservationScope,
  Operation,
} from '../../../../shared/mexerica/model-profile/index.ts'
import type { VisionMime } from '../../../../shared/mexerica/vision-image.ts'
import type { GrokBatch, ReconcileGrokCall } from './grok-responses-tool-state.ts'
import type { GrokModelCallUsage } from './grok-responses-wire.ts'
import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { ToolTurnRef } from './tool-exchange-contract.ts'

export type { GrokModelCallUsage } from './grok-responses-wire.ts'
export const GROK_RESPONSES_REVISION = '1'
export const isDirectGrokResponses = (baseUrl: string) => baseUrl === GROK_RESPONSES_BASE
const MAX_POSTS = 16

type Profile = Omit<CapabilityInput, 'identity' | 'now' | 'profile' | 'request'>
type Image = Readonly<{ mime: VisionMime; bytes: Uint8Array }>
type Options = Pick<NativeToolAdapter, 'peerVersion' | 'authority' | 'approval'> & {
  profile: (operation: Operation) => Profile | undefined
  tools: NativeToolAdapter['tools']
  authorizeTool: (...args: Parameters<NativeToolAdapter['authorizeTool']>) => unknown
  image?: Image
  authorizeImage?: (image: Image, scope: ObservationScope, model: string) => boolean
  reconcile?: ReconcileGrokCall
  reportUsage: (call: GrokModelCallUsage) => void
  send?: typeof fetch
  now?: () => number
}
type Run = Parameters<NativeToolAdapter['run']>[0]
type Local = {
  ref: ToolTurnRef
  user: Record<string, unknown>
  batches: GrokBatch[]
  posts: number
}

function imagePart(image: Image) {
  const { bytes, mime } = image
  const clean = bytes.byteLength <= MAX_VISION_BYTES && cleanVisionImage(bytes, mime)

  if (!clean) throw failed()

  return { type: 'input_image', image_url: `data:${mime};base64,${clean.toString('base64')}` }
}

export function createGrokResponses({
  peerVersion,
  profile,
  authority,
  authorizeTool,
  approval,
  tools,
  image,
  authorizeImage,
  reconcile,
  reportUsage,
  send = fetch,
  now = Date.now,
}: Options) {
  if (image && image.bytes.byteLength > MAX_VISION_BYTES) throw failed()
  const media = image && { mime: image.mime, bytes: Uint8Array.from(image.bytes) }
  const snapshot = tools.map((tool) => ({
    definition: structuredClone(tool.definition),
    run: tool.run,
  }))
  let local: Local | undefined
  let busy = false
  let started = false
  let context: Pick<Profile, 'scope' | 'delivery'> | undefined
  let selectedModel: string | undefined

  function requireProfile(operation: Operation, model: string) {
    const input = profile(operation)
    const access = authority()
    const identity = { provider: 'xai', channel: 'responses', model, operation }
    const published = publishedProfile(identity)

    if (
      !input ||
      !access ||
      published?.published.status !== 'yes' ||
      input.delivery.adapter !== GROK_RESPONSES_REVISION ||
      input.scope.team !== access.team ||
      input.scope.credentialRevision !== access.credentialRevision ||
      input.scope.termsRevision !== access.termsRevision ||
      (context && !isDeepStrictEqual(context, { scope: input.scope, delivery: input.delivery }))
    )
      throw failed()
    const decision = resolveCapability({
      ...input,
      identity,
      profile: published,
      now: new Date(now()).toISOString(),
    })
    const gates = [
      input.observation?.authorization,
      input.observation?.advertised,
      input.implementation,
      input.policy,
      input.choice,
    ]

    if (
      decision.status !== 'yes' &&
      !(
        operation !== 'chat' &&
        decision.reason === 'consent-required' &&
        gates.every((gate) => gate?.status !== 'conditional')
      )
    )
      throw failed()
    context ??= structuredClone({ scope: input.scope, delivery: input.delivery })

    return { decision, scope: input.scope }
  }

  const allowed: NativeToolAdapter['authorizeTool'] = (definition, key) => {
    if (!selectedModel) return false

    try {
      const { decision } = requireProfile('tools', selectedModel)

      return (
        (!decision.consentRequired || definition.consentRequired) &&
        authorizeTool(structuredClone(definition), key) === true
      )
    } catch {
      return false
    }
  }

  function check(model: string, signal: AbortSignal) {
    signal.throwIfAborted()
    requireProfile('chat', model)
    if (media) {
      const { scope } = requireProfile('describe', model)

      if (authorizeImage?.(structuredClone(media), structuredClone(scope), model) !== true)
        throw failed()
    }
    if (snapshot.some(({ definition }) => !allowed(definition))) throw failed()
    signal.throwIfAborted()
  }

  async function run({ connection, exchange, request, signal, cut }: Run, resume?: ToolTurnRef) {
    const { model, baseUrl } = connection

    if (busy || (!resume ? started : !local || !isDeepStrictEqual(local.ref, resume))) {
      if (!resume) exchange.close()
      throw failed()
    }
    busy = true
    started = true
    selectedModel = model
    try {
      if (!isDirectGrokResponses(baseUrl)) throw failed()
      check(model, signal)
      const functions = grokFunctions(snapshot)

      local ??= {
        ref: exchange.ref,
        user: {
          role: 'user',
          content: [
            { type: 'input_text', text: request.prompt },
            ...(media ? [imagePart(media)] : []),
          ],
        },
        batches: [],
        posts: 0,
      }
      const state = local

      if (resume)
        for (const { calls } of state.batches) for (const item of calls) item.prepared = undefined

      while (state.posts < MAX_POSTS) {
        check(model, signal)
        const key = await connection.key()

        if (!key) throw failed()
        const reflectsKey = nativeOutputGuard(key)
        const blockedOutput = nativeVisibleGuard(reflectsKey, request)

        if (blockedOutput()) throw failed()
        const input = await replayGrokInput(state.user, state.batches, exchange, {
          signal,
          check: () => check(model, signal),
          reconcile,
        })
        const body = JSON.stringify({
          model,
          instructions: request.systemPrompt,
          input: [
            ...(request.history?.map(({ role, text }) =>
              role === 'user'
                ? { role, content: [{ type: 'input_text', text }] }
                : {
                    role,
                    type: 'message',
                    content: [{ type: 'output_text', text, annotations: [] }],
                  },
            ) ?? []),
            ...input,
          ],
          ...(functions.length ? { tools: functions } : {}),
          store: false,
          include: ['reasoning.encrypted_content'],
        })

        if (reflectsKey(body) || (await connection.key()) !== key) throw failed()
        check(model, signal)
        revalidateReplay(exchange, state.batches)
        signal.throwIfAborted()
        state.posts++
        let isCut = false
        const output = await postGrokResponse({
          send,
          now,
          signal,
          body,
          model,
          key,
          reflectsKey,
          report: reportUsage,
          cut: () => {
            isCut = true
          },
        })

        if ((await connection.key()) !== key) throw failed()
        check(model, signal)
        const parsed = grokOutput(output, isCut)

        if (blockedOutput(parsed.text.join(''), parsed.calls)) throw failed()
        if (!parsed.calls.length) {
          exchange.close()
          local = undefined
          for (const part of parsed.text) if (part) request.text(part)
          if (isCut) cut?.()

          return
        }
        const pending = parsed.calls.map(({ id, name, args }) => {
          const prepared = exchange.prepare(id, name, args)

          return { checkpoint: exchange.checkpoint(prepared), prepared }
        })

        state.batches.push({ input: parsed.input, calls: pending })
      }
      throw failed()
    } catch {
      if (!local || local.posts >= MAX_POSTS) {
        local = undefined
        if (!signal.aborted) exchange.close()
      }
      throw failed()
    } finally {
      busy = false
      selectedModel = undefined
    }
  }

  const adapter = (resume?: ToolTurnRef): NativeToolAdapter => ({
    id: 'xai-responses',
    revision: GROK_RESPONSES_REVISION,
    peerVersion,
    resume,
    authority,
    authorizeTool: allowed,
    approval,
    tools: snapshot,
    run: (input) => run(input, resume),
  })

  return {
    start: adapter(),
    resume: () => (!busy && local ? adapter(structuredClone(local.ref)) : undefined),
  }
}
