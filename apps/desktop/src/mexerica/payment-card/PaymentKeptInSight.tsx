import { useEffect, useRef, useState } from 'react'

import { PocketFacts } from '../pocket/PocketFacts'

import { amountLine, receiverFact } from './payment'

import type { Payment } from './payment-field'

/** The conversation fades this much of its top edge (`.t-scroll-fade`). */
const FADE = '-24px 0px 0px'

/**
 * How much and to whom, right above the buttons, while a low window hides where the card says it. In a
 * window that holds the card it draws nothing.
 */
export function PaymentKeptInSight({ payment }: { payment: Payment }) {
  const ref = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState({ amount: false, receiver: false })

  useEffect(() => {
    const card = ref.current?.closest('[data-pocket-card]')
    // The card's title says the amount, unless the request does not.
    const amount =
      card?.querySelector('[data-payment-amount]') ??
      document.getElementById(card?.getAttribute('aria-labelledby') ?? '')
    const receiver = card?.querySelector('[data-payment-receiver]')

    if (!amount || !receiver || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, intersectionRatio } of entries)
          setAway((now) => ({
            ...now,
            [target === amount ? 'amount' : 'receiver']: intersectionRatio < 0.9,
          }))
      },
      { threshold: 0.9, scrollMargin: FADE },
    )

    observer.observe(amount)
    observer.observe(receiver)

    return () => observer.disconnect()
  }, [])

  return (
    // Read aloud, the card has already said it.
    <div ref={ref} aria-hidden className="-mb-1 mt-3 text-[13.5px] leading-[1.3] empty:hidden">
      {(away.amount || away.receiver) && (
        <PocketFacts
          facts={[
            ...(away.amount ? [amountLine(payment)] : []),
            ...(away.receiver ? [receiverFact(payment)] : []),
          ]}
        />
      )}
    </div>
  )
}
