import { TriangleAlert } from 'lucide-react'

import { t } from '../../i18n'
import { connectorName } from '../approvals/other-actions'
import { dataName } from '../pocket/data-names'
import { PocketCode } from '../pocket/PocketCode'
import { PocketFacts } from '../pocket/PocketFacts'

import { amountFacts, currencyFacts, paymentWarnings, receiverFact } from './payment'

import type { Payment } from './payment-field'

const yesOrNo: Record<string, () => string> = { true: () => t('Yes'), false: () => t('No') }

function source({ account, service }: Payment): string {
  const name = service && connectorName(service)

  if (!name) return account ?? t('Not given|payment')

  return account
    ? t('{account}, at {service}', { account, service: name })
    : t('{service} (account not given)', { service: name })
}

/** Who receives it, where it comes from and what it is for, always in sight, with what is missing. */
export function PaymentAsked({ payment }: { payment: Payment }) {
  const { amount, reason, more = [] } = payment
  const [receiverName, receiver] = receiverFact(payment)
  // With an amount, the card's title says it.
  const [[amountName, unsaid], ...currency] = amountFacts(payment)
  const missingAmount = [
    [amountName, <bdi data-payment-amount="">{unsaid}</bdi>] as const,
    ...currency,
  ]

  return (
    <div data-payment-asked="" className="flex flex-col gap-3">
      <div className="text-[13.5px] leading-[1.5]">
        <PocketFacts
          facts={[
            ...(amount ? currencyFacts(payment) : missingAmount),
            [receiverName, <bdi data-payment-receiver="">{receiver}</bdi>],
            [t('Paid from|payment'), source(payment)],
            [t('What for|payment'), reason ?? t('Not given|payment')],
            ...more.map(([name, value]) => [dataName(name), yesOrNo[value]?.() ?? value] as const),
          ]}
        />
      </div>
      {paymentWarnings(payment).map((warning) => (
        <p
          key={warning}
          className="flex items-start gap-1.5 text-[13.5px] leading-[1.45] text-main"
        >
          <TriangleAlert aria-hidden className="mt-[3px] size-3.5 shrink-0 text-status-warning" />
          <span className="min-w-0 text-balance">{warning}</span>
        </p>
      ))}
    </div>
  )
}

function opened(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** The request as the service receives it, for who wants to check it. */
export function PaymentSent({ payment, input }: { payment: Payment; input?: unknown }) {
  const { tool, service, sent } = payment
  const data = sent === undefined ? input : opened(sent)

  return (
    <div className="flex flex-col gap-2">
      {tool && (
        <PocketFacts
          facts={[
            [
              t('Tool'),
              service
                ? t('{tool}, from the {name} connector', { tool, name: connectorName(service) })
                : tool,
            ],
          ]}
        />
      )}
      {data !== undefined && <PocketCode raw label={t('Data')} value={data} />}
    </div>
  )
}
