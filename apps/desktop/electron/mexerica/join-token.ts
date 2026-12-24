import { ADD_COMPUTER_ENABLED, ADD_COMPUTER_UNAVAILABLE } from '../../src/mexerica/availability.ts'
import { signedIn, stillCurrent } from '../account-request.ts'
import { call } from '../atlas/client.ts'

type BoxJoin = { token: string; expiresAt: string; apiUrl: string | null; cliInstallUrl?: string }

/** The one-time code that adds a computer, always with the server it is for. */
export async function boxJoinToken(): Promise<BoxJoin> {
  // Refused before the backend is asked for a pairing credential (mexerica/availability.ts).
  if (!ADD_COMPUTER_ENABLED) throw new Error(ADD_COMPUTER_UNAVAILABLE)
  const account = await signedIn()
  const body = { expiresInSec: 3600 }
  const join = await call<BoxJoin>('POST', '/agent/devices/join-tokens', body, { retry: false })

  stillCurrent(account)

  // With no server named, the CLI would pick one itself.
  return { ...join, apiUrl: join.apiUrl || account.api }
}
