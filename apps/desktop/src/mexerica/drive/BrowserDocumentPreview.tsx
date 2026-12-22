import { useLayoutEffect, useRef } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { driveAccessRejected } from './browser'
import { placeErrorOf } from './place'

import type { DriveDoc } from './contract'

type Props = {
  teamId: string
  doc?: DriveDoc
  error: unknown
  loading: boolean
  onClose: () => void
  onRetry: () => void
}

export function BrowserDocumentPreview({ teamId, doc, error, loading, onClose, onRetry }: Props) {
  const preview =
    !error && doc && (doc.scope === 'personal' || doc.scope === 'team') && !doc.archived
      ? doc
      : undefined
  const reason = placeErrorOf(error)
  const heading = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    if (preview?.id) heading.current?.focus()
  }, [preview?.id])

  if (loading)
    return (
      <p role="status" className="p-6 text-sm text-secondary">
        {t('Loading…')}
      </p>
    )
  if (!preview)
    return (
      <div className="flex flex-col items-center gap-3 p-8 text-sm text-secondary">
        <div role="alert" className="flex flex-col items-center gap-3 text-center">
          <p>
            {driveAccessRejected(error) ? t('Access removed') : t('Could not open this document.')}
          </p>
          {reason && <p>{reason}</p>}
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('Back')}
          </Button>
          <Button size="sm" onClick={onRetry}>
            {t('Retry')}
          </Button>
        </div>
      </div>
    )

  return (
    <section className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
      <Button size="sm" variant="ghost" onClick={onClose}>
        {t('Back')}
      </Button>
      <h1
        ref={heading}
        tabIndex={-1}
        className="mt-3 text-xl font-semibold break-words focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        {preview.title}
      </h1>
      <div className="selectable py-4">
        <MessageResponse disableRawHtml teamId={teamId}>
          {preview.content}
        </MessageResponse>
      </div>
    </section>
  )
}
