import { locale, t } from '../../i18n'

import type { BillingQuote, PaymentState, PlanKind } from './preview-types'

export function formatQuote(quote: BillingQuote): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: quote.currency,
  }).format(quote.amount)
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat(locale).format(value)
}

export function formatRenewalDate(value: string | Date): string {
  const date =
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00`)
      : new Date(value)

  return new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(date)
}

export function formatLocalDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value

  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(date)
}

export function planName(plan: PlanKind): string {
  return plan === 'cloud_ai' ? 'Cloud with AI' : 'Cloud'
}

export function paymentStateLabel(state: PaymentState): string {
  switch (state) {
    case 'active':
      return t('Active')
    case 'payment_due':
      return t('Payment due|billing')
    case 'suspended':
      return t('Suspended')
    case 'ending':
      return t('Ending')
  }
}

export function paymentStateTone(state: PaymentState): 'success' | 'warning' | 'muted' {
  if (state === 'active') return 'success'
  if (state === 'payment_due' || state === 'suspended') return 'warning'

  return 'muted'
}
