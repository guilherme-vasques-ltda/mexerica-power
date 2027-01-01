import { AsyncLocalStorage } from 'node:async_hooks'

// A send checks who is in the team, and which computers it has, dozens of times before the Agent
// starts. After this, every check reads again: what the Agent does later never rests on these.
const KEPT_MS = 2_000

type Reads = { until: number; answers: Map<string, Promise<unknown>>; preparing?: true }

const current = new AsyncLocalStorage<Reads>()

/** Runs a request in which each {@link readOnce} is asked of the database once, for 2 s. */
export const withRequestReads = <T>(run: () => T): T =>
  current.run({ until: performance.now() + KEPT_MS, answers: new Map() }, run)

/**
 * For work that only looks, such as choosing the tools an Agent is offered. {@link readPrepared}
 * is asked once here too. What a tool does when it is called runs outside, and reads again.
 */
export const whilePreparing = <T>(run: () => T): T =>
  current.run({ until: performance.now() + KEPT_MS, answers: new Map(), preparing: true }, run)

/** A route that reads as above. Not for one that checks access again before it answers. */
export const onceEach = <T>(_c: unknown, next: () => Promise<T>) => withRequestReads(next)

/** For the last check before something opens: it reads now, whatever the request already read. */
export const outsideRequestReads = <T>(run: () => T): T => current.exit(run)

/** The answer this request already has for `key`, or a new one; outside such a request, always new. */
export function readOnce<T>(key: string, read: () => Promise<T>): Promise<T> {
  const reads = current.getStore()

  if (!reads || performance.now() >= reads.until) return read()
  const known = reads.answers.get(key) as Promise<T> | undefined

  if (known) return known
  const answer = read()

  reads.answers.set(key, answer)
  answer.catch(() => reads.answers.delete(key))

  return answer
}

/** As {@link readOnce}, but only {@link whilePreparing}: for what a request may change as it runs. */
export const readPrepared = <T>(key: string, read: () => Promise<T>): Promise<T> =>
  current.getStore()?.preparing ? readOnce(key, read) : read()
