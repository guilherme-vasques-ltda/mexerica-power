import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { ceilingText, coverageText, metaPdfIssueText, sizeText } from './copy'

import type { MetaPdfOffer } from '../../../shared/mexerica/meta-pdf'
import type { MetaPdfShownIssue } from './api'
import type { ReactNode } from 'react'

export function Row({
  label,
  children,
  note,
}: {
  label: string
  children: ReactNode
  note?: string
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-[12.5px] text-secondary">{label}</dt>
      <dd className="min-w-0 text-right">
        <span className="break-words text-[13px] tabular-nums text-main">{children}</span>
        {note && <span className="block text-[12px] text-tertiary">{note}</span>}
      </dd>
    </div>
  )
}

function useSecondsLeft(deadline: number, now: () => number) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((deadline - now()) / 1000)))

  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((deadline - now()) / 1000)))

    tick()
    const id = setInterval(tick, 1000)

    return () => clearInterval(id)
  }, [deadline, now])

  return left
}

/** Exactly what goes to Meta for this one PDF, and what Meta may keep, before Send. */
export function MetaPdfReview({
  offer,
  running,
  issue,
  now = Date.now,
  onBack,
  onReviewAgain,
  onSend,
}: {
  offer: MetaPdfOffer
  running: boolean
  issue?: MetaPdfShownIssue
  now?: () => number
  onBack: () => void
  onReviewAgain: () => void
  onSend: () => void
}) {
  const left = useSecondsLeft(offer.expiresAt, now)
  const problem = left === 0 ? 'consent_required' : issue

  function status() {
    if (running)
      return (
        <span role="status" className="flex items-center gap-2">
          <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
          {t('Approve in the system window. Then Meta reads the PDF…')}
        </span>
      )
    if (problem)
      return (
        <span role="alert" className="text-status-danger">
          {metaPdfIssueText(problem)}
        </span>
      )

    return (
      <span className="tabular-nums">
        {t('This review expires in {seconds} s.', { seconds: left })}
      </span>
    )
  }

  return (
    <>
      <ModalBody className="space-y-3">
        <h3 className="text-[14px] font-medium text-main">{t('Check before sending')}</h3>
        <dl className="divide-y divide-line-control/60">
          <Row label={t('File')} note={sizeText(offer.file.bytes)}>
            {offer.file.name}
          </Row>
          <Row label={t('Reading limits')}>{coverageText(offer.coverage)}</Row>
          <Row label={t('Destination')} note={offer.destination.model}>
            Meta
          </Row>
          <Row label={t('Who pays')}>{offer.destination.payerLabel}</Row>
          <Row label={t('Most it may cost')} note={t('Rounded up to the cent.')}>
            {ceilingText(offer.maxUsdMicros)}
          </Row>
        </dl>
        <div className="space-y-1 rounded-lg bg-surface-sunken p-3">
          <p className="text-[12px] text-tertiary">{t('Question sent with the PDF')}</p>
          <p className="line-clamp-4 whitespace-pre-wrap break-words text-[12.5px] text-main">
            {offer.question}
          </p>
        </div>
        <ul className="list-disc space-y-1 pl-4 text-[12px] leading-5 text-secondary">
          <li>
            {t(
              'The whole PDF goes to Meta with storage turned off. That does not guarantee Meta keeps nothing.',
            )}
          </li>
          <li>{t('There is no guarantee the whole document is read.')}</li>
          <li>{t('The answer shows only here and is not saved in the chat history.')}</li>
        </ul>
      </ModalBody>
      <ModalFooter status={status()}>
        <Button variant="ghost" size="sm" disabled={running} onClick={onBack}>
          {t('Back')}
        </Button>
        {problem && !running ? (
          <Button size="sm" onClick={onReviewAgain}>
            {t('Review again')}
          </Button>
        ) : (
          <Button size="sm" disabled={running} onClick={onSend}>
            {t('Send to Meta')}
          </Button>
        )}
      </ModalFooter>
    </>
  )
}
