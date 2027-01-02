// The questions about a place with no name, as the page of the bar gets them.
import { isBarCrop, isBarDestination } from '../../../../../../../packages/skyberga/src/bar.ts'
import { fields } from '../settings-wire.ts'

const ID = /^[a-f0-9-]{36}$/u
const COMMON = ['id', 'check', 'kind', 'what', 'to']

export function isSeenNotice(value: unknown): boolean {
  const picture = fields(value, [...COMMON, 'service'])

  if (!picture && !fields(value, [...COMMON, 'crop'])) return false
  const { id, check, kind, what, to, service, crop } = value

  return (
    ID.test(String(id)) &&
    ID.test(String(check)) &&
    what === 'other' &&
    (picture
      ? kind === 'picture' && isBarDestination(to) && isBarDestination(service)
      : (kind === 'press' || kind === 'point') && to === null && isBarCrop(crop))
  )
}
