import { useEffect, useState } from 'react'

/** Whole seconds until `deadline`, counted down to zero; `now` must be a stable function. */
export function useSecondsLeft(deadline: number, now: () => number) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((deadline - now()) / 1000)))

  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((deadline - now()) / 1000)))

    tick()
    const id = setInterval(tick, 1000)

    return () => clearInterval(id)
  }, [deadline, now])

  return left
}
