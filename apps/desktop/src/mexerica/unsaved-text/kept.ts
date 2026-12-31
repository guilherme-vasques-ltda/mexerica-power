import { accountLeft } from '../../app/accountStorage.ts'

/**
 * What was typed in a document or a project rule and not saved yet, on disk, so it outlives the app
 * as the message field's drafts do (composerDrafts.ts): one signed-in person's, dropped as another
 * signs in or they sign out. One entry per text, so typing in one never rewrites the others.
 */
const PREFIX = 'mexerica.unsavedText.v1:'
const OWNER = 'mexerica.unsavedTextOwner.v1'
const LIMIT = 24

type Entry = { at: number; value: unknown }

const keys = () =>
  Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter(
    (key): key is string => key?.startsWith(PREFIX) ?? false,
  )

function read(key: string): Entry | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as Entry | null
  } catch {
    return null
  }
}

export const readUnsavedText = (key: string): unknown => read(PREFIX + key)?.value

export function dropUnsavedText(key: string) {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // Blocked storage has nothing to drop.
  }
}

/** Keeps `value` as the newest text under `key`; the oldest of too many goes. False when it did not fit. */
export function keepUnsavedText(key: string, value: unknown): boolean {
  if (accountLeft()) return true
  try {
    if (!localStorage.getItem(OWNER)) return true
    const older = keys().filter((kept) => kept !== PREFIX + key)

    if (older.length >= LIMIT) {
      const [oldest] = older.toSorted((a, b) => (read(a)?.at ?? 0) - (read(b)?.at ?? 0))

      localStorage.removeItem(oldest)
    }
    localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value }))

    return true
  } catch {
    // With no room for the new text, an older one must not come back in its place.
    dropUnsavedText(key)

    return false
  }
}

/** Lets go of everything kept. Returns how to put it back. */
export function clearUnsavedText(): () => void {
  try {
    const kept = [OWNER, ...keys()].map((key) => [key, localStorage.getItem(key)] as const)

    for (const [key] of kept) localStorage.removeItem(key)

    return () => {
      for (const [key, value] of kept) if (value !== null) localStorage.setItem(key, value)
    }
  } catch {
    return () => {}
  }
}

/** Binds what is kept to the person signed in; another one's is dropped. */
export function claimUnsavedText(userId: string) {
  try {
    if (localStorage.getItem(OWNER) === userId) return
    clearUnsavedText()
    localStorage.setItem(OWNER, userId)
  } catch {
    // Without storage, closing still warns about an open document.
  }
}
