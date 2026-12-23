import { runNativeToolTurn } from './native-tool-turn.ts'
import { replyCut } from './reply-cut.ts'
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

import type { Hooks, Ready } from './execute-turn.ts'
import type { EngineTool, Turn } from './turn.ts'

export async function executeSelectedVideo(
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
        const cut = await runNativeToolTurn(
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

        return { usage: undefined, legacy: [], cut }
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
        cut: replyCut(reply.history),
      }
    },
  )

  return { coverage: [...value.legacy, ...coverage], usage: value.usage, cut: value.cut }
}
