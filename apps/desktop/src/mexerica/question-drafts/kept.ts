import { accountLeft, accountScoped, showsUser } from '../../app/accountStorage.ts'

/**
 * The answers not sent yet, on disk, so they outlive the app as the message field's drafts do
 * (composerDrafts.ts): one signed-in person's, dropped as another signs in or they sign out. Only
 * ordinary questions get here, never an approval or a secret. The drafts in memory are what the
 * cards show; this is where they start, and where another window's newer ones come from.
 */
export const ANSWER_DRAFTS_KEY = 'mexerica.answerDrafts.v1'

const LIMIT = 24

type Kind = 'words' | 'files'
type Entries = Record<string, unknown>
type Store = { owner: string | null } & Record<Kind, Entries>

/** What this window last read or wrote of each kind, by key. */
const seen: Record<Kind, Map<string, string>> = { words: new Map(), files: new Map() }

const entries = (value: unknown): Entries =>
  value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {}

function read(): Store {
  try {
    const stored = entries(JSON.parse(localStorage.getItem(ANSWER_DRAFTS_KEY) ?? 'null'))

    return {
      owner: typeof stored.owner === 'string' ? stored.owner : null,
      words: entries(stored.words),
      files: entries(stored.files),
    }
  } catch {
    return { owner: null, words: {}, files: {} }
  }
}

function write(store: Store) {
  try {
    localStorage.setItem(ANSWER_DRAFTS_KEY, JSON.stringify(store))

    return true
  } catch {
    return false
  }
}

/** Binds what is kept to the person signed in; another one's is dropped. */
export function claimAnswerDrafts(userId: string) {
  if (read().owner !== userId) write({ owner: userId, words: {}, files: {} })
}

export function clearAnswerDrafts() {
  try {
    localStorage.removeItem(ANSWER_DRAFTS_KEY)
  } catch {
    // Blocked storage has nothing to clear.
  }
}

/** Keeps `value` as the newest of its kind; nothing under `key` when undefined. */
export function keepAnswer(kind: Kind, key: string, value: unknown) {
  if (accountLeft() || !accountScoped('')) return
  const store = read()

  if (!store.owner) return
  const json = value === undefined ? undefined : JSON.stringify(value)

  if (json === undefined) seen[kind].delete(key)
  else seen[kind].set(key, json)
  const { [key]: before, ...others } = store[kind]

  if (JSON.stringify(before) === json) return
  const all = Object.entries(json === undefined ? others : { ...others, [key]: value })

  for (const [old] of all.slice(0, -LIMIT)) seen[kind].delete(old)
  if (write({ ...store, [kind]: Object.fromEntries(all.slice(-LIMIT)) })) return
  // With no room for the new one, the older one under its key must not come back in its place.
  if (before === undefined || write({ ...store, [kind]: others })) seen[kind].delete(key)
  else seen[kind].set(key, JSON.stringify(before))
}

/** Lets go of the kept answers whose place `matches`, once sent or dismissed. */
export function dropKeptAnswers(kind: Kind, matches: (place: Entries) => boolean) {
  for (const [key, value] of Object.entries(read()[kind]))
    if (matches(entries(entries(value).place))) keepAnswer(kind, key, undefined)
}

export function keptSnapshot() {
  const scope = accountScoped('')
  const store = read()

  if (!scope || accountLeft() || !store.owner || !showsUser(store.owner)) return

  return { scope, store }
}

export function removeClosedKept(
  snapshot: NonNullable<ReturnType<typeof keptSnapshot>>,
  closed: Record<Kind, ReadonlySet<string>>,
) {
  const current = keptSnapshot()

  if (!current || current.scope !== snapshot.scope || current.store.owner !== snapshot.store.owner)
    return
  let changed = false

  for (const kind of ['words', 'files'] as const)
    for (const key of closed[kind]) {
      const value = current.store[kind][key]

      if (
        value === undefined ||
        JSON.stringify(value) !== JSON.stringify(snapshot.store[kind][key])
      )
        continue
      delete current.store[kind][key]
      changed = true
    }
  if (changed) write(current.store)
}

/**
 * What changed on disk since this window last looked: everything, for an account just `entered`, then
 * only what another window wrote, undefined for what it let go of.
 */
export function keptChanges(kind: Kind, entered: boolean): [string, unknown][] {
  const known = seen[kind]

  if (entered) known.clear()
  if (!accountScoped('')) return []
  const now = read()[kind]
  const gone = [...known.keys()].filter((key) => !(key in now))
  const changed = Object.entries(now).filter(([key, value]) => {
    const json = JSON.stringify(value)

    if (known.get(key) === json) return false
    known.set(key, json)

    return true
  })

  for (const key of gone) known.delete(key)

  return [...gone.map((key): [string, unknown] => [key, undefined]), ...changed]
}

/** Another window changed the kept answers. */
export function onKeptElsewhere(listener: () => void) {
  const changed = (event: StorageEvent) => {
    if (event.key === null || event.key === ANSWER_DRAFTS_KEY) listener()
  }

  window.addEventListener('storage', changed)

  return () => window.removeEventListener('storage', changed)
}
