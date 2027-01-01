// The declaration Google asks for before it gets private files (google-access.ts), for a connection
// Pi keeps: the same questions and rule, one answer per team, kept in Pi's file beside the
// connection, where pi-files.mjs reads it. Removing the connection or changing its key drops it.
import {
  googleRevision,
  readGoogleAccess,
} from '../../../../runtime/image/mexerica/google-files.mjs'
import { saveGoogleAccess } from '../../../../runtime/image/mexerica/pi-connections.mjs'

import { createGoogleAccess } from './google-access.ts'

import type { KeyStore } from './compatible-connection.ts'

/** What google-access.ts keeps under names of its own, in the connection's two places for it. */
function answersOf(dir: string, id: string, team: string): KeyStore {
  const save = (account: string, value: unknown) =>
    saveGoogleAccess(
      dir,
      id,
      account.includes('.declaration.')
        ? { teams: { ...readGoogleAccess(dir, id)?.teams, [team]: value } }
        : { project: value },
    )

  return {
    get: async (account) => {
      const kept = readGoogleAccess(dir, id)
      // No check of Google's own billing exists, so none is kept.
      const value = account.includes('.declaration.')
        ? kept?.teams?.[team]
        : account.includes('.credential-project.')
          ? kept?.project
          : undefined

      return value === undefined ? null : JSON.stringify(value)
    },
    set: async (account, value) => save(account, JSON.parse(value)),
    delete: async (account) => save(account, undefined),
  }
}

export const piGoogleAccess = (dir: string, id: string, team: string) =>
  createGoogleAccess({
    store: answersOf(dir, id, team),
    currentConnection: async () => {
      const connectionRevision = googleRevision(dir, id)

      return connectionRevision ? { deviceScope: 'pi', connectionRevision } : null
    },
  })
