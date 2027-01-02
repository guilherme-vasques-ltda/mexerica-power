import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { requireRecentVerification } from '@/lib/identity/step-up'
import { WEB_CLIENT_HEADER } from '@/mexerica/web-client-channel'

import { hasHadAi } from './history'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

/** The page's server puts the header on every request, so a browser cannot leave it out. */
export const fromWeb = (c: Context) => c.req.header(WEB_CLIENT_HEADER) !== undefined

const gateDeps = { hasHadAi, verify: requireRecentVerification }

/**
 * From the web, the first AI of a computer is connected as in the app. Any later one takes the
 * confirmation that deleting an account takes: what it connects outlives the web session.
 */
export async function requireWebConfirmation(
  c: Context<{ Variables: TeamAuthVariables }>,
  runtimeId: string,
  deps = gateDeps,
): Promise<void> {
  if (!fromWeb(c)) return
  const ref = parseLocalRuntimeId(runtimeId)

  if (ref && !(await deps.hasHadAi(ref))) return
  await deps.verify(c.get('userId'), c.get('sessionId'), true)
}
