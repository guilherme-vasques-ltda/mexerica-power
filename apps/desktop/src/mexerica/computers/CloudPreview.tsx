import { Cloud } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { sameCloudOffer, validCloudOffer } from './cloud-preview-state'

import type { CloudOffer, CloudPreview as Preview, CloudRead } from './cloud-preview-state'

function unavailable(reason: Extract<CloudRead, { kind: 'unavailable' }>['reason']) {
  switch (reason) {
    case 'stock':
      return t('No Box available right now.')
    case 'permission':
      return t('Ask a team administrator to buy a Box.')
    case 'ai':
      return t('Connect compatible AI first.')
    case 'region':
      return t('Mexerica Cloud is not available in this region.')
    case 'offer':
      return t('No confirmed offer right now.')
  }
}

function statusText(status: Extract<CloudRead, { kind: 'subscription' }>['status']) {
  switch (status) {
    case 'awaitingPayment':
      return t('Awaiting payment')
    case 'confirmingPayment':
      return t('Confirming payment')
    case 'preparing':
      return t('Preparing your Box')
    case 'active':
      return t('Subscription active')
    case 'blocked':
      return t('Activation needs help')
    case 'renewalDue':
      return t('Renewal payment pending')
    case 'suspended':
      return t('Suspended')
    case 'ending':
      return t('Subscription ending')
    case 'ended':
      return t('Subscription ended')
  }
}

function OfferTerms({ offer }: { offer: CloudOffer }) {
  const intlLocale = Intl.NumberFormat.supportedLocalesOf(locale)[0] ?? 'en'
  const price = new Intl.NumberFormat(intlLocale, {
    style: 'currency',
    currency: offer.currency,
    currencyDisplay: 'code',
  }).format(offer.amountMinor / 100)
  const region = new Intl.DisplayNames(intlLocale, { type: 'region' }).of(offer.region)

  return (
    <div className="space-y-1 text-sm text-secondary">
      <p className="font-semibold tabular-nums text-main">
        {t('{price} per month', { price: `\u2068${price}\u2069` })}
      </p>
      <p>
        <bdi>{region ?? offer.region}</bdi>
        {' · '}
        <bdi>
          {t('{cpu} vCPU · {memory} GB RAM', { cpu: offer.vcpus, memory: offer.memoryGiB })}
        </bdi>
      </p>
    </div>
  )
}

function Subscription({ read }: { read: Extract<CloudRead, { kind: 'subscription' }> }) {
  const date = new Date(read.periodEnd ?? '')
  const hasDate = Number.isFinite(date.getTime())
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })

  return (
    <div className="space-y-1 text-sm text-secondary">
      <p role="status" className="font-semibold text-main">
        {statusText(read.status)}
      </p>
      {hasDate && (read.status === 'active' || read.status === 'ending') && (
        <p>
          {read.status === 'active'
            ? t('Renews on {date}', { date: formatter.format(date) })
            : t('Period ends on {date}', { date: formatter.format(date) })}
        </p>
      )}
      {read.status === 'active' && read.needsAI && <p>{t('Connect your AI in Computers.')}</p>}
      {(read.status === 'blocked' ||
        read.status === 'renewalDue' ||
        read.status === 'suspended' ||
        read.status === 'ending' ||
        read.status === 'ended') && (
        <details>
          <summary className="w-fit cursor-pointer py-1 text-main">{t('Support')}</summary>
          <p>{t('Ask support about payment, cancellation, or exporting your data.')}</p>
        </details>
      )}
    </div>
  )
}

export function CloudPreview({ read: initial, confirm }: Preview) {
  const titleId = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const inFlight = useRef(false)
  const [result, setResult] = useState<CloudRead>()
  const [review, setReview] = useState<CloudOffer>()
  const [busy, setBusy] = useState(false)
  const [changed, setChanged] = useState(false)
  const read = result ?? initial
  const offer = read.kind === 'offer' && validCloudOffer(read.offer) ? read.offer : null
  const open = !!review && !!offer && sameCloudOffer(review, offer)

  useEffect(() => {
    if (result && result.kind !== 'offer') title.current?.focus({ preventScroll: true })
  }, [result])

  if (read.kind === 'hidden') return null

  const checkout = async () => {
    if (!offer || !open || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      const next = await confirm(offer)

      if (
        next.kind === 'changed' &&
        validCloudOffer(next.offer) &&
        !sameCloudOffer(offer, next.offer)
      ) {
        setResult({ kind: 'offer', offer: next.offer })
        setChanged(true)
      } else {
        setResult(next.kind === 'updated' ? next.read : { kind: 'unavailable', reason: 'offer' })
        setChanged(false)
      }
      setReview(undefined)
    } catch (error) {
      toast.apiError(t('Could not confirm the offer.'), error, { fallback: t('Try again.') })
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className="mb-3 min-w-0 rounded-xl border border-line-control/60 bg-surface px-4 py-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h3
            ref={title}
            id={titleId}
            tabIndex={-1}
            className="flex items-center gap-2 font-semibold text-main"
          >
            <Cloud aria-hidden className="size-4 shrink-0 text-secondary" />
            Mexerica Cloud
          </h3>
          <p className="text-xs text-secondary">{t('Preview only. No payment is taken.')}</p>
          {offer && (
            <>
              {changed && (
                <p role="status" className="text-sm text-warning">
                  {t('The offer changed. Check the new price before confirming.')}
                </p>
              )}
              <OfferTerms offer={offer} />
              <p className="text-sm text-secondary">{t('AI is not included.')}</p>
            </>
          )}
          {read.kind === 'subscription' && <Subscription read={read} />}
          {!offer && read.kind !== 'subscription' && (
            <p role="status" className="text-sm text-secondary">
              {unavailable(read.kind === 'unavailable' ? read.reason : 'offer')}
            </p>
          )}
        </div>
        {offer && (
          <Button
            size="sm"
            onClick={() => {
              setReview(offer)
            }}
          >
            {changed ? t('Review offer') : t('Buy Box')}
          </Button>
        )}
      </div>
      <Modal
        open={open}
        title={t('Review subscription')}
        onClose={busy ? undefined : () => setReview(undefined)}
        footer={
          <ModalFooter>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => setReview(undefined)}
            >
              {t('Cancel')}
            </Button>
            <Button size="sm" disabled={busy} onClick={() => void checkout()}>
              {busy ? t('Checking…') : t('Confirm offer')}
            </Button>
          </ModalFooter>
        }
      >
        {review && (
          <ModalBody className="space-y-2">
            <OfferTerms offer={review} />
            <p className="text-sm text-secondary">{t('AI is not included.')}</p>
            <p className="text-xs text-secondary">{t('Preview only. No payment is taken.')}</p>
          </ModalBody>
        )}
      </Modal>
    </section>
  )
}
