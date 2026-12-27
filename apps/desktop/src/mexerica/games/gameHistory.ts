// History and local-only media share one atomic write. Equal files are stored once per conversation.
import { isGameMedia } from './media.ts'
import { isGame } from './project.ts'
import type { GameMedia } from './media.ts'
import type { Game } from './project.ts'

export type Snapshot = { game: Game; media: GameMedia; test?: string }
export type History = { revision: string; entries: Snapshot[] }
type Stored = {
  revision: string
  files: string[]
  entries: { game: Game; slots: Record<string, number>; test?: string }[]
}
export function packHistory(history: History): Stored {
  const files: string[] = []
  const entries = history.entries.map(({ game, media, test }) => {
    const slots: Record<string, number> = {}

    for (const [name, url] of Object.entries(media)) {
      const existing = files.indexOf(url)

      slots[name] = existing < 0 ? files.push(url) - 1 : existing
    }

    return { game, slots, test }
  })

  return { revision: history.revision, entries, files }
}

export function restoreHistory(row: Stored): History {
  if (
    !Array.isArray(row.entries) ||
    row.entries.length > 10 ||
    typeof row.revision !== 'string' ||
    !Array.isArray(row.files)
  )
    throw new Error('Invalid game history')
  const entries = row.entries.map(({ game, slots, test }) => {
    const media = Object.fromEntries(Object.entries(slots).map(([k, i]) => [k, row.files[i]]))

    if (!isGame(game) || !isGameMedia(media) || (test !== undefined && typeof test !== 'string'))
      throw new Error('Invalid game history')

    return { game, media, test }
  })

  return { revision: row.revision, entries }
}

function legacy(scope: string): History {
  const old: unknown = JSON.parse(localStorage.getItem('mexerica-games:' + scope) ?? '[]')

  if (!Array.isArray(old) || old.length > 10 || !old.every(isGame))
    throw new Error('Invalid game history')

  return { revision: 'legacy', entries: old.map((game) => ({ game, media: {} })) }
}

export class StaleGame extends Error {}

export function gameHistory(scope: string, save?: History): Promise<History> {
  return new Promise((resolve, reject) => {
    const fail = (error: unknown) =>
      reject(error instanceof Error ? error : new Error('Could not access local game drafts'))
    const request = indexedDB.open('mexerica-games-drafts', 1)

    request.onupgradeneeded = () => request.result.createObjectStore('drafts')
    request.onerror = () => fail(request.error)
    request.onsuccess = () => {
      const db = request.result

      try {
        const tx = db.transaction('drafts', save ? 'readwrite' : 'readonly')
        const store = tx.objectStore('drafts')
        const current = store.get(scope)
        let result: History

        tx.onabort = () => fail(tx.error)
        tx.oncomplete = () => resolve(result)
        current.onsuccess = () => {
          try {
            const stored = current.result as Stored | undefined

            if (!save) {
              result = stored ? restoreHistory(stored) : legacy(scope)

              return
            }
            if ((stored?.revision ?? 'legacy') !== save.revision) throw new StaleGame()
            result = { ...save, revision: crypto.randomUUID() }
            store.put(packHistory(result), scope)
          } catch (error) {
            fail(error)
            tx.abort()
          }
        }
      } catch (error) {
        fail(error)
      } finally {
        db.close()
      }
    }
  })
}
