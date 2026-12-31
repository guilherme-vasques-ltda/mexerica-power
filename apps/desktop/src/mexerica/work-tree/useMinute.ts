import { useEffect, useState } from 'react'

import { pollWhileVisible } from '../../lib/pollWhileVisible'

/** The time, a minute at a time, for ages that stay right while the screen is open. */
export function useMinute(): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => pollWhileVisible(() => setNow(Date.now()), 60_000), [])

  return now
}
