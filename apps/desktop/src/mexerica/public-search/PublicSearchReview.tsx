import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { ceilingText, publicSearchFailureText, reserveText } from './publicSearchCopy'

import type {
  PublicSearchFailure,
  PublicSearchHeldOffer,
} from '../../../shared/mexerica/public-search'
import type { ReactNode } from 'react'

function Row({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-[12.5px] text-secondary">{label}</dt>
      <dd className="text-right">
        <span className="text-[13px] tabular-nums text-main">{children}</span>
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

/** The server's offer, shown as it came: who pays, the ceiling, the reserve and no cost yet. */
export function PublicSearchReview({
  offer,
  confirming,
  failure,
  now = Date.now,
  onBack,
  onReviewAgain,
  onConfirm,
}: {
  offer: PublicSearchHeldOffer
  confirming: boolean
  failure?: PublicSearchFailure['reason']
  now?: () => number
  onBack: () => void
  onReviewAgain: () => void
  onConfirm: () => void
}) {
  const left = useSecondsLeft(offer.deadline, now)
  const expired = left === 0 || failure === 'expired'
  const lowered = offer.maxCostMicros < offer.requestedMaxCostMicros
  const problem = expired ? 'expired' : failure

  function status() {
    if (confirming)
      return (
        <span role="status" className="flex items-center gap-2">
          <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
          {t('Confirming…')}
        </span>
      )
    if (problem)
      return (
        <span role="alert" className="text-status-danger">
          {publicSearchFailureText(problem)}
        </span>
      )

    return (
      <span className="tabular-nums">
        {t('This offer expires in {seconds} s.', { seconds: left })}
      </span>
    )
  }

  return (
    <>
      <ModalBody className="space-y-3">
        <h3 className="text-[14px] font-medium text-main">{t('Confirm before searching')}</h3>
        <dl className="divide-y divide-line-control/60">
          <Row label={t('Search with')} note={offer.connection.model}>
            {`Anthropic · ${offer.connection.label}`}
          </Row>
          <Row label={t('Who pays')}>{t('The owner of this connection')}</Row>
          <Row
            label={t('Cost limit')}
            note={
              lowered
                ? t('You asked for up to {amount}.', {
                    amount: ceilingText(offer.requestedMaxCostMicros),
                  })
                : undefined
            }
          >
            {ceilingText(offer.maxCostMicros)}
          </Row>
          <Row label={t('Expected reserve')} note={t('Not a charge. Rounded up to the cent.')}>
            {reserveText(offer.reservedCostMicros)}
          </Row>
          <Row label={t('Actual cost')}>{t('Not known yet')}</Row>
        </dl>
        <div className="space-y-1 rounded-lg bg-surface-sunken p-3">
          <p className="text-[12px] text-tertiary">{t('What will be sent')}</p>
          <p className="line-clamp-4 whitespace-pre-wrap break-words text-[12.5px] text-main">
            {offer.query}
          </p>
          <p className="text-[12px] text-tertiary">{t('The chat history is not sent.')}</p>
        </div>
      </ModalBody>
      <ModalFooter status={status()}>
        <Button variant="ghost" size="sm" disabled={confirming} onClick={onBack}>
          {t('Back')}
        </Button>
        {expired && !confirming ? (
          <Button size="sm" onClick={onReviewAgain}>
            {t('Review again')}
          </Button>
        ) : (
          <Button size="sm" disabled={confirming} onClick={onConfirm}>
            {t('Confirm search')}
          </Button>
        )}
      </ModalFooter>
    </>
  )
}
