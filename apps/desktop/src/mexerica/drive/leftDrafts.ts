import { storageUser } from '../../app/accountStorage.ts'
import { readUnsavedText } from '../unsaved-text/kept.ts'

// When somebody last signed out on this computer, and who: nobody named means every account.
const SIGNED_OUT = 'mexerica.signedOut.v1'

const draftKeys = (user = '') =>
  Array.from({ length: window.sessionStorage.length }, (_, index) =>
    window.sessionStorage.key(index),
  ).filter(
    (key): key is string =>
      key?.startsWith(user ? `["drive",${JSON.stringify(user)},` : '["drive",') ?? false,
  )

/** Whether a document has typed text a restart would erase: in this window's session, where it stays
 * after the person moves to another page, and not on disk too. */
export function hasLeftDrafts(): boolean {
  try {
    return draftKeys().some((key) => readUnsavedText(key) === undefined)
  } catch {
    return false
  }
}

/** Whether somebody signed out, in any window, since an account last came into this one. */
export function signedOut(): boolean {
  try {
    const mark = localStorage.getItem(SIGNED_OUT)

    return mark !== null && mark !== window.sessionStorage.getItem(SIGNED_OUT)
  } catch {
    return false
  }
}

/** Lets go of the documents' text as the person signs out. Each window has its own: the others see
 * the mark and drop theirs in `dropSignedOutDrafts`. Returns how to put it back. */
export function clearLeftDrafts(everyAccount = false): () => void {
  try {
    const user = everyAccount ? '' : (storageUser() ?? '')
    const mark = localStorage.getItem(SIGNED_OUT)
    const kept = draftKeys(user).map(
      (key) => [key, window.sessionStorage.getItem(key) ?? ''] as const,
    )

    localStorage.setItem(SIGNED_OUT, `${String(Date.now())}:${user}`)
    for (const [key] of kept) window.sessionStorage.removeItem(key)

    return () => {
      if (mark === null) localStorage.removeItem(SIGNED_OUT)
      else localStorage.setItem(SIGNED_OUT, mark)
      for (const [key, text] of kept) window.sessionStorage.setItem(key, text)
    }
  } catch {
    return () => {}
  }
}

/** Drops what this window still has of who signed out, before anyone comes into it. */
export function dropSignedOutDrafts(): void {
  if (!signedOut()) return
  try {
    const mark = localStorage.getItem(SIGNED_OUT) ?? ''

    for (const key of draftKeys(mark.slice(mark.indexOf(':') + 1)))
      window.sessionStorage.removeItem(key)
    window.sessionStorage.setItem(SIGNED_OUT, mark)
  } catch {
    // Storage that throws keeps no text either.
  }
}
