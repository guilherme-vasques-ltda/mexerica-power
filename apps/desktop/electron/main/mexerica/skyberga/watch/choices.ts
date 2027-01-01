// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Sample } from '../surface-look.ts'

export type Choice = Pick<
  Sample,
  'appPid' | 'windowId' | 'appName' | 'windowTitle' | 'startTime' | 'bundleId' | 'focused'
>

export function usableChoice(value: unknown): value is Choice {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Partial<Choice>

  return (
    typeof item.appPid === 'number' &&
    Number.isSafeInteger(item.appPid) &&
    item.appPid > 0 &&
    typeof item.windowId === 'number' &&
    Number.isSafeInteger(item.windowId) &&
    item.windowId > 0 &&
    typeof item.focused === 'boolean' &&
    typeof item.startTime === 'string' &&
    /^\d+:\d+$/u.test(item.startTime) &&
    [item.appName, item.windowTitle, item.bundleId].every(
      (x) => typeof x === 'string' && x.length > 0,
    )
  )
}
