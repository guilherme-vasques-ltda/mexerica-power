import { X } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { engineInstanceId } from '../../../shared/mexerica/engine-instance.ts'
import { asksForVideo, videoPath } from '../../../shared/mexerica/video-attachments.ts'
import { modelName } from '../../components/agent/panel/modelSelectorParts'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { VideoAttachmentDetails } from '../video-attachments/details'

import { AttachmentCoverage } from './AttachmentCoverage'
import { windowApi } from './contract.ts'
import {
  armResponsesAttachments,
  disarmResponsesAttachments,
  dismissResponsesCoverage,
  responsesCoverageOf,
  subscribeResponsesCoverage,
} from './handoff.ts'
import { isCandidatePath } from './selection.ts'
import { useResponsesAttachmentsConsent } from './useResponsesAttachmentsConsent'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { ComposerSend } from '../../components/agent/panel/composerMentionChips'
import type { ConsentContext } from './consent-flow.ts'

/** The version 1 offer is OpenAI's; a version 2 offer names its own provider, model and payer. */
const PROVIDER = 'OpenAI'

export type ResponsesAttachmentsTarget = {
  sessionId?: string
  teamId?: string
  runtimeId?: string
  provider?: string
  options?: readonly SessionConfigOption[]
  videoDestination?: 'turn' | 'topic' | 'blocked' | { channelId: string }
}

function consentContext(target: ResponsesAttachmentsTarget): ConsentContext | null {
  const model = target.options?.find((option) => option.kind === 'model')
  const { sessionId, teamId } = target
  const instanceId = engineInstanceId(target.runtimeId)

  if (!sessionId || !teamId || !instanceId || !model?.currentValue) return null

  return {
    instanceId,
    teamId,
    conversationId: sessionId,
    model: model.currentValue,
    modelLabel: modelName(model) || model.currentValue,
    provider: PROVIDER,
    ...(target.videoDestination === 'topic' && { topic: true }),
  }
}

const offered = (paths: readonly string[]) =>
  paths.some(isCandidatePath) &&
  typeof windowApi()?.mexericaResponsesAttachmentsCapability === 'function'

/**
 * Asks before a send in an open conversation that carries a PDF or WAV. A host without the
 * capability, a new conversation or no such file sends exactly as before, in the same call.
 */
export function useResponsesAttachmentsSend(target: ResponsesAttachmentsTarget) {
  const consent = useResponsesAttachmentsConsent()
  const shown = useSyncExternalStore(subscribeResponsesCoverage, () =>
    responsesCoverageOf(target.sessionId),
  )

  const wrapSend =
    (send: ComposerSend): ComposerSend =>
    // Keeps the old synchronous result when nothing is asked, like the sends it wraps.
    // eslint-disable-next-line sonarjs/function-return-type
    (text, paths, people, options) => {
      if (asksForVideo(target.provider)) return send(text, paths, people, options)
      const context = consentContext(target)

      const video = paths.some(videoPath)

      if (
        video &&
        (!context ||
          target.videoDestination === 'blocked' ||
          target.videoDestination === 'topic' ||
          !text.trim() ||
          options?.mode === 'computerWait')
      ) {
        toast.error(
          t('Video attachments are not available here.'),
          t('Remove the video to send your message.'),
        )

        return false
      }
      if (!context || (!video && !offered(paths))) return send(text, paths, people, options)
      const channelId =
        video && typeof target.videoDestination === 'object'
          ? target.videoDestination.channelId
          : undefined
      const selected = channelId
        ? { ...context, conversationId: channelId, channelBot: context.conversationId }
        : context

      return consent.request(paths, selected, text.trim()).then(async (outcome) => {
        if (outcome.kind === 'cancelled') return false
        if (outcome.kind === 'legacy') return video ? false : send(text, paths, people, options)
        armResponsesAttachments(
          selected.conversationId,
          paths,
          outcome.meta,
          outcome.names,
          selected.channelBot
            ? { instanceId: context.instanceId, model: context.model, botId: selected.channelBot }
            : undefined,
        )
        try {
          // A steer would upload the files the old way; a queued turn takes the receipt instead.
          const mode = options?.mode === 'computerWait' ? 'computerWait' : 'queue'

          return await send(text, paths, people, { ...options, mode })
        } finally {
          disarmResponsesAttachments()
        }
      })
    }

  const ui = (
    <>
      {consent.dialog}
      {shown && target.sessionId && (
        <div className="relative mb-2 rounded-[14px] surface-raised px-3 py-2.5 pr-10">
          <div className="absolute top-1.5 right-1.5">
            <IconButton
              label={t('Close')}
              icon={<X />}
              onClick={() => dismissResponsesCoverage(target.sessionId!)}
            />
          </div>
          {shown.coverage.length > 0 && (
            <AttachmentCoverage coverage={shown.coverage} names={shown.names} />
          )}
          {shown.video?.map(({ id, review }) => (
            <VideoAttachmentDetails
              key={id}
              name={shown.names[id] ?? t('Video')}
              review={review}
              afterSend
            />
          ))}
        </div>
      )}
    </>
  )

  return { wrapSend, ui }
}
