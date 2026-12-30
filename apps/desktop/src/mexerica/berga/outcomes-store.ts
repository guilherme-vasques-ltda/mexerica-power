import { readLocalStorage } from '../../app/localStorage.ts'

export const OUTCOMES_KEY = 'mexerica.berga.expectedResults.v1'
export const MAX_RESULTS = 12
export const MAX_RESULT_LENGTH = 160

const CHANGE = 'mexerica:berga-expected-results'

export type ResultScope = { teamId: string; userId: string; requestId: string }
export type ExpectedResult = {
  id: string
  title: string
  checked: boolean
  sessionId: string
}

type Store = { hidden: Record<string, true>; requests: Record<string, ExpectedResult[]> }

const accountKey = ({ teamId, userId }: ResultScope) => JSON.stringify([teamId, userId])
const requestKey = ({ teamId, userId, requestId }: ResultScope) =>
  JSON.stringify([teamId, userId, requestId])

function dictionary(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function validResult(value: unknown): value is ExpectedResult {
  const row = dictionary(value)

  return (
    typeof row.id === 'string' &&
    typeof row.title === 'string' &&
    row.title.length > 0 &&
    row.title.length <= MAX_RESULT_LENGTH &&
    typeof row.checked === 'boolean' &&
    typeof row.sessionId === 'string'
  )
}

export function parseOutcomes(raw: string | null): Store {
  try {
    const value = dictionary(JSON.parse(raw ?? '{}'))

    return {
      hidden: Object.fromEntries(
        Object.entries(dictionary(value.hidden)).filter(([, hidden]) => hidden === true),
      ) as Store['hidden'],
      requests: Object.fromEntries(
        Object.entries(dictionary(value.requests))
          .filter(([, rows]) => Array.isArray(rows))
          .map(([key, rows]) => [
            key,
            (rows as unknown[]).filter(validResult).slice(0, MAX_RESULTS),
          ]),
      ),
    }
  } catch {
    return { hidden: {}, requests: {} }
  }
}

export function outcomesOf(store: Store, scope: ResultScope) {
  return {
    visible: !store.hidden[accountKey(scope)],
    rows: store.requests[requestKey(scope)] ?? [],
  }
}

export const readOutcomes = () => readLocalStorage(OUTCOMES_KEY)

export function subscribeOutcomes(listener: () => void) {
  const changed = (event: StorageEvent) => {
    if (event.key === OUTCOMES_KEY || event.key === null) listener()
  }

  window.addEventListener(CHANGE, listener)
  window.addEventListener('storage', changed)

  return () => {
    window.removeEventListener(CHANGE, listener)
    window.removeEventListener('storage', changed)
  }
}

function write(change: (store: Store) => void): boolean {
  const store = parseOutcomes(readOutcomes())

  change(store)
  try {
    localStorage.setItem(OUTCOMES_KEY, JSON.stringify(store))
  } catch {
    return false
  }
  window.dispatchEvent(new window.Event(CHANGE))

  return true
}

export function showOutcomes(scope: ResultScope, visible: boolean) {
  return write((store) => {
    const key = accountKey(scope)

    if (visible) delete store.hidden[key]
    else store.hidden[key] = true
  })
}

/** Apply a local change to the latest list. Marking a result never changes a request or step. */
export function editOutcomes(
  scope: ResultScope,
  edit: (rows: ExpectedResult[]) => ExpectedResult[],
) {
  return write((store) => {
    const key = requestKey(scope)
    const rows = edit(store.requests[key] ?? []).slice(0, MAX_RESULTS)

    if (rows.length) store.requests[key] = rows
    else delete store.requests[key]
  })
}

export function clearOutcomes(): void {
  try {
    localStorage.removeItem(OUTCOMES_KEY)
  } catch {
    // Best effort during sign-out, as for other renderer-only data.
  }
}
