/** The conversations shown with a composer that may call: a composer finds its own by the page. */
export const callable = new Map<string, string>()
const listeners = new Set<() => void>()

export const onScopeChange = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export const scopesChanged = () => {
  for (const listener of listeners) listener()
}
