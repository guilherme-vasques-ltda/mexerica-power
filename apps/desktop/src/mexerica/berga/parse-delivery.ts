import { isRaw } from './parse-raw.ts'

import type { BergaDeliveryLink } from './step-types.ts'

const key = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/u.test(value)
const label = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 100 &&
  value === value.trim() &&
  /^[^\p{Cc}<>]+$/u.test(value)

export function parseDelivery(value: unknown): BergaDeliveryLink | undefined {
  if (!isRaw(value) || Object.keys(value).some((key) => !['id', 'name', 'part'].includes(key)))
    return undefined
  const { id, name, part } = value

  if (!key(id) || (name !== undefined && !label(name)) || (part !== undefined && !key(part)))
    return undefined

  return { id, ...(name ? { name } : {}), ...(part ? { part } : {}) }
}
