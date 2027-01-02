import { normalizedApi } from '../../auth/accounts.ts'

/** The signed-in account on its server, spelled as the app's own account key; null when no one is signed in. */
export const credentialScope = (session: { userId: string | null; api: string }) =>
  session.userId ? `${session.userId}@${normalizedApi(session.api)}` : null
