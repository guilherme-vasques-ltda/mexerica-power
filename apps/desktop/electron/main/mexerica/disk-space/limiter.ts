/** Lets only so many run at the same time; the rest wait their turn. */
export function limiter(max: number) {
  let running = 0
  const waiting: (() => void)[] = []

  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve))
    else running += 1
    try {
      return await work()
    } finally {
      const next = waiting.shift()

      if (next) next()
      else running -= 1
    }
  }
}
