// What a listed route does for the app and never for the page: a Bot's key outlives the session.
import { refusal } from './headers'

const BOT_BRIDGE = /^\/mexerica-bot-bridge\/owner\/[^/]+$/u
const MAKES_KEY = new Set<unknown>(['invite', 'enroll', 'rotate'])

/** The request to pass on, its body unchanged, or the refusal to hand to the browser. */
export async function withoutKeys(request: Request, path: string): Promise<Request | Response> {
  if (!BOT_BRIDGE.test(path)) return request
  const body = await request.arrayBuffer()
  let kind: unknown

  try {
    kind = (JSON.parse(new TextDecoder().decode(body)) as { kind?: unknown } | null)?.kind
  } catch {
    return refusal(400, 'invalid_request', 'The request body is not valid JSON')
  }
  if (MAKES_KEY.has(kind))
    return refusal(403, 'app_only', 'Connect this Agent in the Mexerica app')

  return new Request(request, { body, signal: request.signal })
}
