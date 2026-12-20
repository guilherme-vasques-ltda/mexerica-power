// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { LegalDocumentDialog } from './LegalDocumentDialog'

import type {
  LegalConsentStatus,
  LegalDocId,
  LegalDocStatus,
} from '../../../shared/mexerica/legal-consent'

function formatConsentDate(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return null

  return new Intl.DateTimeFormat(locale || undefined, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date)
}

function docSummary(doc: LegalDocStatus): string {
  const version = doc.version ?? doc.requiredVersion
  const when = formatConsentDate(doc.acceptedAt)

  if (doc.accepted && when) {
    return t('Version {version} · Accepted on {date}', { version, date: when })
  }

  return t('Version {version} · Not accepted yet', { version })
}

export function LegalConsentAccountCard() {
  const [status, setStatus] = useState<LegalConsentStatus | null>(null)
  const [supported, setSupported] = useState(true)
  const [readingDoc, setReadingDoc] = useState<LegalDocId | null>(null)

  useEffect(() => {
    let active = true

    api
      .mexericaLegalConsentRead()
      .then((res) => {
        if (!active) return
        if (!res.supported) setSupported(false)
        else setStatus(res.status)
      })
      .catch(() => {
        // Keep account settings usable if the consent lookup fails transiently.
      })

    return () => {
      active = false
    }
  }, [])

  if (!supported || !status) return null

  const items: { id: LegalDocId; title: string; doc: LegalDocStatus }[] = [
    { id: 'terms', title: t('Terms of Service'), doc: status.terms },
    { id: 'privacy', title: t('Privacy Policy'), doc: status.privacy },
  ]

  return (
    <>
      <div className="mt-6 space-y-3">
        <div className="flex items-center gap-2.5">
          <MexeriquinhaImage
            art="berga"
            state="livre"
            size={32}
            className="size-8 shrink-0 object-contain"
          />
          <div>
            <h3 className="text-[13.5px] font-semibold text-primary">{t('Terms and Privacy')}</h3>
            <p className="text-[12px] text-tertiary">
              {t('Acceptance record saved on your Mexerica account.')}
            </p>
          </div>
        </div>

        <div className="divide-y divide-line-control rounded-lg border border-line-control/70 bg-surface">
          {items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-primary">{item.title}</span>
                  {item.doc.accepted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-status-success/15 px-2 py-0.5 text-[11px] font-medium text-status-success">
                      <Check className="size-3" aria-hidden="true" />
                      {t('Accepted')}
                    </span>
                  ) : (
                    <span className="rounded-full bg-status-attention/15 px-2 py-0.5 text-[11px] font-medium text-status-attention">
                      {t('Pending')}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[12px] text-tertiary">{docSummary(item.doc)}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setReadingDoc(item.id)}
              >
                {t('Read')}
              </Button>
            </div>
          ))}
        </div>
      </div>

      <LegalDocumentDialog doc={readingDoc} onClose={() => setReadingDoc(null)} />
    </>
  )
}
