import { attachmentError } from './responses-attachment-bytes.ts'

import type { bindingSession } from './bindings.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type {
  OriginalPdfEngine,
  OriginalPdfContext,
  OriginalPdfDestination,
} from './original-pdf-engine.ts'
import type { Ready } from './original-pdf-profile.ts'
import type {
  AuthorizeResponsesAttachment,
  AttachmentIntent,
  ResponsesAttachmentHost,
  StageAttachmentRequest,
} from './responses-attachment-host.ts'

export function attachmentIngress(
  configured: () => ResponsesAttachmentHost | undefined,
  profile: (
    id: string,
    model: string,
    conversation?: string,
    revision?: string,
  ) => Promise<Ready & { session: ReturnType<typeof bindingSession> }>,
  engine: () => OriginalPdfEngine,
  source: () => NativeProviderSource | undefined,
) {
  return {
    async prove(
      context: OriginalPdfContext & { bindingRevision: string },
      model: string,
      signal: AbortSignal,
      check: () => void,
      confirm: (destination: OriginalPdfDestination) => Promise<boolean>,
    ) {
      const { bindingRevision, ...selected } = context
      const ready = await profile(
        selected.instanceId,
        model,
        selected.conversation,
        bindingRevision,
      )
      const guard = () => {
        check()
        if (ready.session.active.has(selected.conversation)) throw attachmentError('unavailable')
      }

      return engine().prove(ready, selected, signal, guard, confirm)
    },
    async capability(id: string, model: string, context?: OriginalPdfContext) {
      const host = configured()

      return host
        ? profile(id, model).then(
            (found) => host.capability(found, context ? { engine: engine(), context } : undefined),
            () => null,
          )
        : null
    },
    async videoCapability(
      id: string,
      model: string,
      context: OriginalPdfContext,
      channel?: string,
    ) {
      const host = configured()

      return host
        ? profile(id, model).then(
            (found) => host.videoCapability(found, { context, source: source(), channel }),
            () => null,
          )
        : null
    },
    async stage(
      id: string,
      request: StageAttachmentRequest,
      authorize: AuthorizeResponsesAttachment,
      context?: OriginalPdfContext,
    ) {
      const host = configured()

      if (!host) throw attachmentError('unsupported')

      return host.stage(
        await profile(id, request.model),
        request,
        authorize,
        context ? { engine: engine(), context } : undefined,
        context && request.videoVersion === 1
          ? {
              context,
              source: source(),
              channel: request.channelBot ? request.conversationId : undefined,
            }
          : undefined,
      )
    },
    async keepChannelVideo(
      target: OriginalPdfContext,
      channel: string,
      model: string,
      intent: AttachmentIntent,
      prompt: string,
      guard: { signal: AbortSignal; check: () => void },
      post: () => Promise<void>,
    ) {
      const host = configured()

      if (!host) throw attachmentError('unsupported')
      const ready = await profile(target.instanceId, model)

      const check = () => {
        guard.check()
        ready.check()
      }

      await host.keepChannelVideo(
        ready,
        target,
        channel,
        intent,
        prompt,
        { signal: guard.signal, check },
        async () => {
          check()
          await post()
        },
      )
    },
  }
}
