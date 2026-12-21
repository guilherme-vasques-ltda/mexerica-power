import { requireMainProcessConsent } from '../consent.ts'
import { activeLocaleCode, t } from '../main/i18n.ts'

import type { MetaPdfDestination, MetaPdfOffer } from '../../shared/mexerica/meta-pdf.ts'
import type { WebContents } from 'electron'

type Charge = MetaPdfDestination & { maxUsdMicros: number }

function billing({ model, payerLabel, maxUsdMicros }: Charge) {
  const currency = new Intl.NumberFormat(activeLocaleCode(), {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'code',
    maximumFractionDigits: 2,
  })

  return [
    `${t('Maximum charge for this request')}: ${currency.format(Math.ceil(maxUsdMicros / 10_000) / 100)}`,
    `${t('Provider')}: Meta`,
    `${t('Model')}: ${model}`,
    `${t('Billed to')}: ${t('The account on your {provider} connection', { provider: 'Meta' })} (${payerLabel})`,
  ].join('\n')
}

const retention = () =>
  t(
    'The service receives only the files you authorize. It may keep the content and charge for use. The service and sources apply to your account.',
  )

export function confirmMetaPdfTest(sender: WebContents, charge: Charge, signal: AbortSignal) {
  const title = t('Test connection')

  return requireMainProcessConsent(
    sender,
    {
      title,
      message: title,
      detail: `${billing(charge)}\n\n${t('Mexerica sends one sample PDF it made to test the connection. Your files and messages are not sent.')}\n\n${retention()}`,
      confirmLabel: t('Run test'),
      review: {
        filesLabel: t('Attachments'),
        files: [{ name: t('Sample PDF made by Mexerica') }],
      },
    },
    signal,
  )
}

export function confirmMetaPdfSend(sender: WebContents, offer: MetaPdfOffer, signal: AbortSignal) {
  const title = t('Send attachments to {provider}?', { provider: 'Meta' })
  const number = new Intl.NumberFormat(activeLocaleCode())

  return requireMainProcessConsent(
    sender,
    {
      title,
      message: title,
      detail: `${billing({ ...offer.destination, maxUsdMicros: offer.maxUsdMicros })}\n\n${retention()}`,
      confirmLabel: t('Send attachments'),
      review: {
        filesLabel: t('Attachments'),
        files: [
          {
            name: offer.file.name,
            detail: t(
              'The whole file goes. Text through page {text}; images through page {visual}.',
              {
                text: number.format(offer.coverage.textThrough),
                visual: number.format(offer.coverage.visualThrough),
              },
            ),
          },
        ],
        prompt: { label: t('Message'), text: offer.question },
      },
    },
    signal,
  )
}

export function confirmMetaPdfConnection(
  sender: WebContents,
  payerLabel: string,
  signal: AbortSignal,
) {
  const title = t('Connect your AI')

  return requireMainProcessConsent(
    sender,
    {
      title,
      message: title,
      confirmLabel: t('Save'),
      review: {
        filesLabel: t('Provider'),
        files: [{ name: 'Meta' }, { name: t('Billed to'), detail: payerLabel }],
      },
    },
    signal,
  )
}
