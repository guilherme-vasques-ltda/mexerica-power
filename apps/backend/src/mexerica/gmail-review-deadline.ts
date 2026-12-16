// One deadline for a Gmail review's attempt (MEP-805): each step between the claim and
// the send waits only until it, and nothing sends after it.
import type { ReviewDeps } from './gmail-review-service'

export class OutOfTime extends Error {}

const DEADLINE_CHECK_MS = 100

/**
 * Waits for a step only until the attempt's one deadline. The deadline is read on the
 * service's clock each time it is checked, and again when the step answers; it never
 * moves later.
 */
export function before<T>(
  deps: Pick<ReviewDeps, 'now'>,
  deadline: number,
  work: Promise<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let endsAt = Number.POSITIVE_INFINITY
    const check = () => {
      endsAt = Math.min(endsAt, performance.now() + deadline - deps.now())
      const wait = endsAt - performance.now()

      if (wait <= 0) {
        reject(new OutOfTime())

        return
      }
      timer = setTimeout(check, Math.min(wait, DEADLINE_CHECK_MS))
    }

    check()
    work
      .then((value) => {
        // An answer that comes after the deadline, before a timer noticed, is late too.
        if (deadline - deps.now() <= 0) reject(new OutOfTime())
        else resolve(value)
      }, reject)
      .finally(() => clearTimeout(timer))
  })
}
