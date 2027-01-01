// Stands in for electron/main/window-session.ts: a browser tab keeps the surface it showed
// across a reload, the way a Desktop window keeps its own on disk.
import { readConfig } from './auth-config.ts'
import { API_ORIGIN } from './api-origin.ts'
import { parseWindowSurface, restorableSurface } from '../electron/main/window-session-core.ts'

const STORAGE_KEY = 'mexerica.web.window-surface'

type SavedSurface = { account: string; surface: unknown }
type WebStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}
const storage = (globalThis as unknown as { sessionStorage: WebStorage }).sessionStorage

window.addEventListener('mexerica:account-changed', () => {
  try {
    storage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
})

async function currentAccount(): Promise<string | null> {
  const config = await readConfig()

  return config.userInfo ? `${API_ORIGIN}#${config.userInfo.id}` : null
}

async function takeSurface() {
  let saved: SavedSurface

  try {
    saved = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null') as SavedSurface
  } catch {
    return null
  }
  if (typeof saved?.account !== 'string') return null

  return restorableSurface(
    { account: saved.account, surface: parseWindowSurface(saved.surface) },
    await currentAccount(),
  )
}

export function reportWindowSurface(_event: unknown, raw: unknown) {
  const surface = parseWindowSurface(raw)

  if (!surface) return
  void currentAccount().then((account) => {
    if (account === null) return
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ account, surface }))
    } catch {
      // ignore
    }
  })
}

export const windowSurfaceChannels = {
  'window-session:take-surface': takeSurface,
}
