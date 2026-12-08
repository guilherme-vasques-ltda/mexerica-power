import { ObjectId } from 'mongodb'

const DAY_MS = 86_400_000

/**
 * The first record id written a day before `at`: usage records get their id
 * when they are written, so a time window can use the `_id` index instead of reading the whole
 * collection. The day of slack covers a record written a while after the time it carries.
 */
export function idsFrom(at: Date): ObjectId {
  return ObjectId.createFromTime(Math.floor((at.getTime() - DAY_MS) / 1000))
}
