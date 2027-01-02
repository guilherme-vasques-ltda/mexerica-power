import { useEffect, useRef, useState } from 'react'

import { ImageLightbox } from '../../components/agent/panel/ImageLightbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { showFoundPdf, useFoundPdf } from './foundPdf'
import { dispatchMessageSearchReveal } from './useSearchMessageReveal'

import type { MessageSearchHit } from '../../../shared/mexerica/message-search'

/** The PDF chosen in the results, over them, at the page found; one no longer kept opens its message. */
export function FoundPdfViewer({
  teamId,
  onGone,
}: {
  teamId: string
  onGone: (sessionId: string) => void
}) {
  const hit = useFoundPdf()
  const [read, setRead] = useState<{ hit: MessageSearchHit; bytes: Uint8Array<ArrayBuffer> }>()
  const gone = useRef(onGone)

  useEffect(() => {
    gone.current = onGone
  }, [onGone])
  useEffect(() => () => showFoundPdf(null), [])
  useEffect(() => {
    if (!hit?.attachment?.groupId || !hit.attachment.fileId) return
    let active = true
    const { sessionId, messageId, messageIndex, conversationKind } = hit
    const { groupId, fileId } = hit.attachment

    void window.api
      .mexericaReadFoundFile(teamId, {
        sessionId,
        channel: conversationKind === 'channel',
        groupId,
        fileId,
      })
      .catch(() => null)
      .then((bytes) => {
        if (!active) return
        if (bytes) return setRead({ hit, bytes })
        showFoundPdf(null)
        toast.info(t('This PDF is no longer available. Showing the message it was sent in.'))
        dispatchMessageSearchReveal({ sessionId, messageId, messageIndex, conversationKind })
        gone.current(sessionId)
      })

    return () => {
      active = false
    }
  }, [hit, teamId])

  const attachment = read && read.hit === hit ? hit.attachment : undefined

  return (
    <>
      {hit && !attachment && (
        <p
          role="status"
          className="sticky bottom-0 border-t border-line-control bg-surface-raised px-4 py-2 text-xs text-secondary"
        >
          {t('Opening…')}
        </p>
      )}
      <ImageLightbox
        images={
          read && attachment
            ? [
                {
                  fileName: attachment.fileName,
                  pdf: {
                    teamId,
                    groupId: attachment.groupId ?? '',
                    fileId: attachment.fileId ?? '',
                    size: read.bytes.byteLength,
                    bytes: read.bytes,
                    page: attachment.page,
                  },
                },
              ]
            : []
        }
        index={attachment ? 0 : null}
        onIndexChange={(next) => {
          if (next === null) showFoundPdf(null)
        }}
      />
    </>
  )
}
