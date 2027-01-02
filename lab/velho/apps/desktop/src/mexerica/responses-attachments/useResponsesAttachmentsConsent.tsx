import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { AttachmentConsentDialog } from './AttachmentConsentDialog'
import { offerFor, PrepareError, prepareConsent } from './consent-flow.ts'
import { connectionTestCopy, consentCopy, prepareIssueText } from './copy.ts'

import type { ConsentContext, Offer } from './consent-flow.ts'
import type { SendMeta } from './contract.ts'
import type { Picked } from './selection.ts'

/** legacy: send as before. cancelled: keep the draft. approved: send with this metadata only. */
export type ConsentOutcome =
  | { kind: 'legacy' }
  | { kind: 'cancelled' }
  | { kind: 'approved'; meta: SendMeta; names: Record<string, string> }

type Asking = {
  offer: Offer
  context: ConsentContext
  prompt: string
  resolve: (outcome: ConsentOutcome) => void
}

/**
 * Asks before a send that carries a PDF or WAV the host can read. Without the host capability
 * it answers `legacy` at once, so the composer keeps its old behavior.
 */
export function useResponsesAttachmentsConsent() {
  const [asking, setAsking] = useState<Asking | null>(null)
  const askingRef = useRef<Asking | null>(null)
  const inspecting = useRef(false)

  useEffect(
    () => () => {
      inspecting.current = false
      askingRef.current?.resolve({ kind: 'cancelled' })
    },
    [],
  )

  const request = useStableCallback(
    async (
      paths: readonly string[],
      context: ConsentContext,
      prompt: string,
    ): Promise<ConsentOutcome> => {
      if (askingRef.current || inspecting.current) return { kind: 'cancelled' }
      inspecting.current = true
      const offer = await offerFor(paths, context).catch(() => 'cancelled' as const)
      const abandoned = !inspecting.current

      inspecting.current = false
      if (abandoned || offer === 'cancelled') return { kind: 'cancelled' }
      if (offer === 'video_unavailable') {
        toast.error(
          t('Video attachments are not available here.'),
          t('Remove the video to send your message.'),
        )

        return { kind: 'cancelled' }
      }
      if (offer === 'topic_unavailable') {
        toast.error(
          t('PDFs and recordings are not available in this topic.'),
          t('Remove the file to send your message.'),
        )

        return { kind: 'cancelled' }
      }
      if (offer === 'test_declined' || offer === 'test_failed') {
        const copy = connectionTestCopy()

        if (offer === 'test_declined') toast.info(copy.declined, copy.declinedDetail)
        else toast.error(copy.failed, copy.failedDetail)

        return { kind: 'cancelled' }
      }

      if (!offer) return { kind: 'legacy' }

      return new Promise((resolve) => {
        askingRef.current = { offer, context, prompt, resolve }
        setAsking(askingRef.current)
      })
    },
  )

  function finish(outcome: ConsentOutcome) {
    asking?.resolve(outcome)
    askingRef.current = null
    setAsking(null)
  }

  async function confirm(picked: Picked[]) {
    if (!asking || asking.offer.skipped.length > 0) return
    try {
      const meta = await prepareConsent(
        picked,
        asking.context,
        asking.prompt,
        undefined,
        undefined,
        asking.offer.destination,
      )
      const names = asking.offer.video
        ? {}
        : Object.fromEntries(picked.map(({ file }) => [file.id, file.name]))

      finish({ kind: 'approved', meta, names })
    } catch (err) {
      const issue = err instanceof PrepareError ? err.issue : 'unavailable'

      toast.error(consentCopy().failed, prepareIssueText(issue))
    }
  }

  const dialog = asking ? (
    <AttachmentConsentDialog
      offer={asking.offer}
      provider={asking.context.provider}
      model={asking.context.modelLabel}
      onCancel={() => finish({ kind: 'cancelled' })}
      onWithoutReading={asking.offer.video ? undefined : () => finish({ kind: 'legacy' })}
      onConfirm={confirm}
    />
  ) : null

  return { request, dialog }
}
