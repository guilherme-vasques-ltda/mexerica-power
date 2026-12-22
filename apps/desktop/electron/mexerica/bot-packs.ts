import { callJson } from '../agent/http.ts'

const PREFIX = '/agent/mexerica-bot-packs/'
const METHODS = new Set(['GET', 'PUT'])

/**
 * The packs card's one IPC channel, spread into the app's (main-channels.ts). It only forwards
 * GET and PUT under the packs route; a refusal comes back as its status so the card can tell an
 * older server (404) from a failure.
 */
export const botPacksChannels = {
  'mexerica:botPacksRequest': async (_e: unknown, method: string, path: string, body?: unknown) => {
    if (!METHODS.has(method) || !path.startsWith(PREFIX) || path.includes('..'))
      return { ok: false as const, status: 400 }
    try {
      return { ok: true as const, body: await callJson<unknown>(method, path, body) }
    } catch (error) {
      const status = (error as { status?: unknown } | null)?.status

      return { ok: false as const, status: typeof status === 'number' ? status : 500 }
    }
  },
}
