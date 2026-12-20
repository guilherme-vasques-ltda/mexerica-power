// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ExternalLink, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import type { LegalDocId, LegalDocumentPayload } from './contract'

const FALLBACK_URL: Record<LegalDocId, string> = {
  terms: 'https://www.mexerica.app/terms',
  privacy: 'https://www.mexerica.app/privacy',
}

type DocOutcome =
  | { key: string; kind: 'ready'; payload: LegalDocumentPayload }
  | { key: string; kind: 'error'; message: string }

export function LegalDocumentDialog({
  doc,
  onClose,
}: {
  doc: LegalDocId | null
  onClose: () => void
}) {
  const [attempt, setAttempt] = useState(0)
  const [outcome, setOutcome] = useState<DocOutcome | null>(null)
  const requestKey = doc ? `${doc}:${String(attempt)}` : ''

  useEffect(() => {
    if (!doc) return
    let active = true

    api
      .mexericaLegalDocumentRead(doc, locale)
      .then((payload) => {
        if (active) setOutcome({ key: requestKey, kind: 'ready', payload })
      })
      .catch((err: unknown) => {
        if (active) {
          setOutcome({
            key: requestKey,
            kind: 'error',
            message: err instanceof Error ? err.message : t('Could not load document'),
          })
        }
      })

    return () => {
      active = false
    }
  }, [doc, requestKey])

  const current = outcome?.key === requestKey ? outcome : null
  const loading = doc !== null && current === null
  const payload = current?.kind === 'ready' ? current.payload : null
  const defaultTitle = doc === 'privacy' ? t('Privacy Policy') : t('Terms of Service')
  const title = payload ? `${payload.title} · v${payload.version}` : defaultTitle
  const url = payload?.url ?? (doc ? FALLBACK_URL[doc] : FALLBACK_URL.terms)

  return (
    <Modal
      open={doc !== null}
      onClose={onClose}
      title={title}
      width={620}
      fillHeight
      headerLeading={
        <MexeriquinhaImage
          art="berga"
          state="livre"
          size={28}
          className="size-7 shrink-0 object-contain"
        />
      }
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void api.appOpenExternal(url)}
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-action-primary hover:underline"
          >
            <span>{t('Open on mexerica.app')}</span>
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </button>
          <Button type="button" size="sm" onClick={onClose}>
            {t('Close')}
          </Button>
        </div>
      }
    >
      {loading && (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="size-5 animate-spin text-tertiary" />
        </div>
      )}
      {current?.kind === 'error' && (
        <div className="space-y-3 py-6 text-[13px] text-secondary">
          <p className="text-status-attention">{current.message}</p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('Try again')}
          </Button>
        </div>
      )}
      {payload?.unavailable && (
        <div className="space-y-3 py-6 text-[13px] text-secondary">
          <p>
            {t('Could not load the official document right now. You can open it in your browser.')}
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('Try again')}
          </Button>
        </div>
      )}
      {payload && !payload.unavailable && (
        <div className="space-y-3 text-[13px] leading-relaxed text-secondary">
          {payload.updatedLabel && (
            <p className="border-b border-line-control pb-2.5 text-[12px] text-tertiary">
              {payload.updatedLabel}
            </p>
          )}
          {payload.sections.map((section, idx) => (
            <section key={`${section.heading ?? 'intro'}-${String(idx)}`} className="space-y-1.5">
              {section.heading && (
                <h3 className="pt-1 text-[13.5px] font-semibold text-primary">{section.heading}</h3>
              )}
              {section.paragraphs.map((paragraph, pIdx) => (
                <p key={String(pIdx)}>{paragraph}</p>
              ))}
            </section>
          ))}
        </div>
      )}
    </Modal>
  )
}
