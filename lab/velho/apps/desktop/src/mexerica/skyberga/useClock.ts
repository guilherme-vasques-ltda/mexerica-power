import { useEffect, useState } from 'react'

/**
 * The time, read again every `everyMs`. The cards only draw a countdown with it: the clock
 * that decides is main's, through `expiresAt` and `createdAt`.
 */
export function useClock(now: () => number = Date.now, everyMs = 250): number {
  const [time, setTime] = useState(now)

  useEffect(() => {
    const timer = setInterval(() => setTime(now()), everyMs)

    return () => clearInterval(timer)
  }, [now, everyMs])

  return time
}
