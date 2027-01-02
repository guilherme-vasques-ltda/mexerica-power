import { localInstants } from '../../../../../packages/notice-rule/src/local-date-time.ts'
import { stockQuantityValid } from '../../../shared/mexerica/mail-follow-ups'

import type { StockTerms } from '../../../shared/mexerica/mail-follow-ups'

export type StockFields = {
  item: string
  variant: string
  minimum: string
  until: string
  exact?: string
}

export function stockTermsFrom(
  fields: StockFields,
  zone: string,
  openedAt: number,
): StockTerms | undefined {
  const { item, variant, minimum, until, exact } = fields
  const instants = localInstants(until, zone)
  const expiresAt = instants.length === 1 ? instants[0] : instants.find((value) => value === exact)
  const duration = expiresAt ? Date.parse(expiresAt) - openedAt : 0

  if (
    !item.trim() ||
    !variant.trim() ||
    !stockQuantityValid(Number(minimum), 1) ||
    !expiresAt ||
    !(duration > 0 && duration <= 180 * 86_400_000)
  )
    return

  return { item: item.trim(), variant: variant.trim(), minimum: Number(minimum), expiresAt }
}
