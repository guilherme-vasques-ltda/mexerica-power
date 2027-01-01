import { writeLocalStorage } from '../../app/localStorage.ts'

const KEY = 'mexerica.signedIn.v1'

/** Tells the app's other windows that somebody signed in here. */
export const announceSignIn = () => writeLocalStorage(KEY, String(Date.now()))

/** While this window asks who it is, a sign-in in another one answers it: it reloads as that account. */
export function followSignIn(): () => void {
  const changed = (event: StorageEvent) => {
    if (event.key === KEY && event.newValue) window.location.reload()
  }

  window.addEventListener('storage', changed)

  return () => window.removeEventListener('storage', changed)
}
