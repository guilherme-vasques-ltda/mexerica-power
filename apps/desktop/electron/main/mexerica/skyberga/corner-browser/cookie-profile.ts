import { app } from 'electron'
import { join } from 'node:path'
import { secureCookieCipher } from './cookie-cipher.ts'
import { readCornerCookies } from './cookie-reader.ts'
import { createCookieVault } from './cookie-vault.ts'
import { webDestination } from './destination.ts'
import type { Session } from 'electron'

type Scope = { server: string; account: string }
let vault: ReturnType<typeof createCookieVault> | undefined

function store() {
  vault ??= createCookieVault(
    join(app.getPath('userData'), 'skyberga-corner'),
    secureCookieCipher(),
  )

  return vault
}

export async function restoreCornerProfile(own: Session, scope: Scope, signal: AbortSignal) {
  if (own.storagePath !== null || signal.aborted) return null
  await store().keepOnly(scope)
  const saved = await store().open(scope, signal)

  if (!saved || signal.aborted) return null
  const now = Date.now() / 1000
  let restored = false
  let generation = saved.generation

  for (const cookie of saved.cookies) {
    if (signal.aborted) break
    if (!webDestination(cookie.url) || (cookie.expirationDate ?? 0) <= now) continue
    try {
      await own.cookies.set(cookie)
      restored = true
    } catch {
      continue
    }
  }
  if (signal.aborted) {
    await own.clearData({ dataTypes: ['cookies'] })

    return null
  }

  let writes = Promise.resolve()

  return {
    restored,
    save(until = signal) {
      const next = writes.then(async () => {
        const result = await store().save(
          scope,
          generation,
          () => readCornerCookies(own, until),
          until,
        )

        if (result) generation = result

        return result !== null
      })

      writes = next.then(
        () => undefined,
        () => undefined,
      )

      return next
    },
  }
}

export async function eraseCornerProfile(scope: Scope, own?: Session) {
  await store().erase(scope)
  if (!own || own.storagePath !== null) return
  await own.closeAllConnections()
  await own.clearAuthCache()
  await own.clearData()
  if ((await own.cookies.get({})).length !== 0) throw new Error('Browser data not cleared')
}
