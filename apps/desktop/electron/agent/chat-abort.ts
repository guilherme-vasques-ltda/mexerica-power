import { agentAccount } from './http.ts'

/** What the backend did with the abort, or why we could not find out. */
export type AbortChatResult = {
  /** `local`/`forwarded` come from the backend; the rest are ours. */
  status: 'local' | 'forwarded' | 'not_found' | 'unauthenticated' | 'failed'
  detail?: string
}

/**
 * Ask the server to stop a turn.
 *
 * The backend reports three outcomes: it aborted the run itself (`local`), it
 * forwarded a cancellation to the replica that owns the run (`forwarded`), or
 * it found no such run (404). Keep the local SSE attached after the request:
 * OpenAB owns the terminal state, and its terminal frame is what closes the
 * renderer turn, while the runtime could still hold the session busy.
 */
export async function abortChat(streamId: string): Promise<AbortChatResult> {
  const account = await agentAccount().catch(() => null)

  if (!account) return { status: 'unauthenticated' }
  try {
    const res = await fetch(`${account.api}/agent/chat/${encodeURIComponent(streamId)}/abort`, {
      method: 'POST',
      headers: { authorization: `Bearer ${account.token}` },
      signal: account.signal,
    })

    if (res.status === 404) return { status: 'not_found' }
    if (!res.ok) return { status: 'failed', detail: `HTTP ${String(res.status)}` }
    const body = (await res.json().catch(() => null)) as { status?: unknown } | null
    const reported = body?.status

    return reported === 'local' || reported === 'forwarded'
      ? { status: reported }
      : { status: 'failed', detail: 'unrecognized abort response' }
  } catch (err) {
    return { status: 'failed', detail: err instanceof Error ? err.message : String(err) }
  }
}
