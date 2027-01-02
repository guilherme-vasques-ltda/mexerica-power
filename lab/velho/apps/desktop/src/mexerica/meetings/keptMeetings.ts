// Meetings put away for who recorded them, while another account uses this computer. Kept in
// IndexedDB, in the app's own folder: audio is too large for the other stores.
import { activeTeam } from '../../lib/analytics'
import { showsUser } from '../../app/accountStorage'

import type { PendingMeetingRecovery } from './localMeetingSave'

const STORE = 'meetings'

type Kept = { key: number; meeting: PendingMeetingRecovery }

/** A kept meeting belongs to its team and to the person who recorded it; nobody else sees it. */
export const belongsHere = ({ scope }: PendingMeetingRecovery): boolean =>
  scope.teamId === activeTeam() && showsUser(scope.userId)

/** Runs `work` in one transaction, and resolves once that is on disk. */
async function inStore(work: (store: IDBObjectStore) => unknown): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open('mexerica-kept-meetings', 1)

    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE, { autoIncrement: true })
    opening.onsuccess = () => resolve(opening.result)
    opening.onerror = () => reject(opening.error ?? new Error('Could not open the kept meetings'))
  })

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite', { durability: 'strict' })
      const failed = () => reject(transaction.error ?? new Error('Could not keep the meeting'))

      transaction.oncomplete = () => resolve()
      transaction.onerror = failed
      transaction.onabort = failed
      work(transaction.objectStore(STORE))
    })
  } finally {
    db.close()
  }
}

/** Resolves only once the meeting is on disk; `key` replaces the one put away earlier. */
export async function keepMeeting(meeting: PendingMeetingRecovery, key?: number): Promise<void> {
  await inStore((store) => (key === undefined ? store.add(meeting) : store.put(meeting, key)))
}

/** Saved, or let go by the person: only then it leaves the disk. */
export async function forgetMeeting(key: number): Promise<void> {
  await inStore((store) => store.delete(key))
}

/** The meetings `userId` left on `server`, the oldest first. */
export async function keptMeetings(userId: string, server: string): Promise<Kept[]> {
  const found: Kept[] = []

  await inStore((store) => {
    const cursor = store.openCursor()

    cursor.onsuccess = () => {
      const at = cursor.result

      if (!at) return
      const meeting = at.value as PendingMeetingRecovery

      if (meeting.scope.userId === userId && meeting.scope.server === server)
        found.push({ key: at.key as number, meeting })
      at.continue()
    }
  })

  return found
}
