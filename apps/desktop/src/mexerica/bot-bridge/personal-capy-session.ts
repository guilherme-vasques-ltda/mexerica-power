let current = { version: 0, pending: 0 }
const listeners = new Set<() => void>()

export const capyConnectionState = () => current

export function subscribeCapyConnection(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

function change(pending: number) {
  current = { version: current.version + 1, pending: current.pending + pending }
  listeners.forEach((listener) => listener())
}

export async function duringCapyConnectionChange<T>(call: () => Promise<T>) {
  change(1)
  try {
    return await call()
  } finally {
    change(-1)
  }
}

export function nextCapyPage(pages: (string | undefined)[], cursor: string) {
  return pages.includes(cursor) ? pages : [...pages, cursor]
}

export function previousCapyPage(pages: (string | undefined)[]) {
  return pages.length > 1 ? pages.slice(0, -1) : pages
}
