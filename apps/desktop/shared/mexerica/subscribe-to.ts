/** Who hears of a change: each call adds a listener to the set and answers how to take it out. */
export const subscribeTo =
  <T>(listeners: Set<T>) =>
  (listener: T) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  }
