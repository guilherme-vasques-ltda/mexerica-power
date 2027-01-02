import { record, str } from './parse.ts'

/** The @mexericabot connection on X (MEP-1071); an older server answers 404. */
export type XBotState = { configured: boolean; status: string; username: string }

export function parseXBot(value: unknown): XBotState {
  const body = record(value)

  return {
    configured: body.configured === true,
    status: str(body.status) || 'not_connected',
    username: str(body.username),
  }
}

/** Where the server's one-time bot link starts; the app opens nothing else from that answer. */
export const X_BOT_START_PATH = '/mexerica/x-bot/connect/start'

/** The start link, only when it is on the signed-in server's own origin and path. */
export function xBotStartUrl(api: string, value: unknown): string | null {
  const raw = str(record(value).startUrl)
  const url = URL.parse(raw)
  const server = URL.parse(api)

  if (!url || !server || url.origin !== server.origin || url.pathname !== X_BOT_START_PATH)
    return null
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1')
    return null

  return url.searchParams.get('ticket') ? url.href : null
}
