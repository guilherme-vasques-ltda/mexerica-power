import { claimToolCall, isManaged, unavailable } from './bindings.ts'
import { runNativeToolTurn } from './native-tool-turn.ts'
import { checkedTools } from './policy.ts'
import { attachmentError } from './responses-attachment-bytes.ts'
import { attachmentCoverage, attachmentReferences } from './responses-attachment-coverage.ts'
import { responsesAttachmentInput } from './responses-attachment-input.ts'
import { turnHistory } from './responses-history.ts'
import { containsResponsesMedia } from './responses-request.ts'
import {
  admitSelectedVideo,
  selectedVideoText,
  videoInstructions,
} from './selected-video-admission.ts'
import { runTurn } from './turn.ts'

import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { Binding, bindingSession } from './bindings.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { OriginalPdfEngine } from './original-pdf-engine.ts'
import type { Identity } from './profile.ts'
import type { ResponsesAttachmentHost } from './responses-attachment-host.ts'
import type { EngineTool, Turn } from './turn.ts'

type Ready = {
  account: string
  identity: Identity
  home: string
  bytes: Buffer
  connection: {
    protocol: ProviderProtocol
    model: string
    baseUrl: string
    key: () => Promise<string | null>
  }
  binding: Binding & { revision: string }
  check: () => void
  session: ReturnType<typeof bindingSession>
  tools: readonly EngineTool[]
}
type Hooks = {
  adapter?: NativeToolAdapter
  responsesAttachments?: ResponsesAttachmentHost
  originalPdf?: OriginalPdfEngine
  nativeProviders?: NativeProviderSource
  currentBinding: () => Promise<{ revision: string }>
  monitorAccount: () => AbortSignal | undefined
}

async function executeSelectedVideo(
  ready: Ready,
  turn: Turn,
  hooks: Hooks,
  context: Pick<Parameters<typeof runTurn>[0], 'signal' | 'check' | 'key'>,
) {
  const host = hooks.responsesAttachments

  if (!host) throw attachmentError('unsupported')
  const via = turn.attachments && host.videoVia(turn.attachments)

  if (via === 'gemini' && hooks.adapter?.id !== 'google-generate-content')
    throw attachmentError('unsupported')
  const { options, policy, reviews } = await host.claimVideo(
    ready,
    turn,
    context,
    hooks.nativeProviders,
  )
  const { account, home, bytes, binding, connection, session } = ready
  const { adapter } = hooks
  const { value, coverage } = await admitSelectedVideo(
    options,
    policy,
    reviews,
    ready.identity,
    async (media) => {
      if (adapter) {
        if (adapter.tools.length > 0 || policy.via === 'responses')
          throw attachmentError('unsupported')
        const nativeVideo = adapter.id === 'google-generate-content'

        if (!nativeVideo) turn.selectedVideoDispatched?.()
        await runNativeToolTurn(
          adapter,
          {
            ledger: session.exchanges,
            account,
            bindingRevision: binding.revision,
            model: connection.model,
            baseUrl: connection.baseUrl,
            ...context,
          },
          {
            ...turn,
            ...(nativeVideo
              ? {
                  selectedVideo: () => ({
                    ...media.gemini(),
                    dispatched: turn.selectedVideoDispatched,
                  }),
                }
              : { prompt: selectedVideoText(turn.prompt).dispatch }),
          },
        )

        return { usage: undefined, legacy: [] }
      }
      const tools: readonly EngineTool[] = []
      const history = turnHistory(ready, turn, turn.tools ? checkedTools(turn.tools) : ready.tools)
      const outbound =
        policy.via === 'responses'
          ? responsesAttachmentInput(
              {
                instructions: videoInstructions,
                input: [
                  { content: [...media.responses, { type: 'input_text', text: turn.prompt }] },
                ],
              },
              turn.prompt,
              media.check,
            )
          : undefined
      const omission = policy.via === 'text' ? selectedVideoText(turn.prompt) : undefined
      const request = omission ? { ...turn, prompt: omission.dispatch } : turn

      media.check()
      const reply = await runTurn(
        {
          protocol: connection.protocol,
          model: connection.model,
          home,
          bytes,
          tools,
          monitorAccount: hooks.monitorAccount(),
          ...history.launch,
          ...context,
          ...(outbound && { responsesInput: outbound.apply }),
        },
        connection.baseUrl,
        request,
      )

      if (outbound && (!outbound.submitted() || containsResponsesMedia(reply.history, true)))
        throw attachmentError('unavailable')
      context.check()
      session.tokens += reply.tokens

      return {
        usage: history.finish(
          omission ? { ...reply, history: omission.history(reply.history) } : reply,
        ),
        legacy: attachmentCoverage(options.selections, attachmentReferences(reply.history)).filter(
          ({ submitted }) => submitted.kind !== 'video',
        ),
      }
    },
  )

  return { coverage: [...value.legacy, ...coverage], usage: value.usage }
}

async function runSelectedTurn(
  host: ResponsesAttachmentHost | undefined,
  profile: Ready,
  context: Parameters<typeof runTurn>[0],
  turn: Turn,
) {
  if (turn.attachments) {
    if (!host) throw attachmentError('unsupported')

    return host.run(profile, turn, context)
  }

  return { ...(await runTurn(context, profile.connection.baseUrl, turn)), coverage: undefined }
}

export async function executeTurn(ready: Ready, turn: Turn, hooks: Hooks) {
  const { account, home, bytes, connection, binding, check, session, tools } = ready
  const { adapter } = hooks
  const slot = turn.revision ? turn.conversation : ''

  if (session.active.has(slot)) throw unavailable()
  const controller = new AbortController()
  const signals = [controller.signal]

  if (turn.signal) signals.push(turn.signal)
  if (turn.grant) signals.push(turn.grant.signal)
  const signal = AbortSignal.any(signals)
  const current = () => {
    signal.throwIfAborted()
    check()
  }
  const key = async () => {
    current()
    const saved = await hooks.currentBinding()

    current()
    if (saved.revision !== binding.revision) return null
    const value = await connection.key()

    current()

    return value
  }

  session.active.set(slot, controller)
  try {
    current()
    if (turn.attachments && hooks.responsesAttachments?.isVideo(turn.attachments))
      return await executeSelectedVideo(ready, turn, hooks, { signal, check: current, key })
    if (
      !adapter &&
      turn.attachments &&
      hooks.originalPdf &&
      hooks.responsesAttachments?.isOriginal(turn.attachments)
    ) {
      const coverage = await hooks.responsesAttachments.runOriginal(
        hooks.originalPdf,
        ready,
        turn,
        {
          signal,
          check: current,
          key,
        },
      )

      return { coverage, usage: undefined }
    }
    if (adapter) {
      if (turn.attachments || isManaged(binding)) throw unavailable()
      await runNativeToolTurn(
        adapter,
        {
          ledger: session.exchanges,
          account,
          bindingRevision: binding.revision,
          model: connection.model,
          baseUrl: connection.baseUrl,
          key,
          signal,
          check: current,
        },
        turn,
      )

      return { coverage: undefined, usage: undefined }
    }
    const allowedTools = turn.tools ? checkedTools(turn.tools) : tools
    const history = turnHistory(ready, turn, allowedTools)
    const reply = await runSelectedTurn(
      hooks.responsesAttachments,
      ready,
      {
        protocol: connection.protocol,
        model: connection.model,
        home,
        bytes,
        signal,
        monitorAccount: hooks.monitorAccount(),
        key,
        tools: allowedTools,
        ...history.launch,
        claimToolCall: (callId) => claimToolCall(session.toolCalls, history.id, callId),
        check: current,
      },
      turn,
    )

    current()
    session.tokens += reply.tokens

    return { coverage: reply.coverage, usage: history.finish(reply) }
  } finally {
    session.active.delete(slot)
    controller.abort()
  }
}
