// The one HTTP door to Todoist: a fixed host, a timeout, no redirects. Every call takes the fetch
// to use, so tests run against a simulated Todoist.
export type TodoistFetch = (url: string, init: RequestInit) => Promise<Response>

export const TODOIST_API = 'https://api.todoist.com'
const TIMEOUT_MS = 15_000

/** Status 0 or 5xx: no usable answer, so a write may or may not have happened. */
export class TodoistError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
  ) {
    super(`Todoist answered ${String(status)} (${reason})`)
    this.name = 'TodoistError'
  }

  get unanswered() {
    return this.status === 0 || this.status >= 500
  }
}

const reasonOf = (json: unknown) => {
  const body = json as { error_tag?: unknown; error?: unknown } | null
  const reason = body?.error_tag ?? body?.error

  return typeof reason === 'string' ? reason.slice(0, 80) : 'error'
}

export async function send(
  path: string,
  init: RequestInit,
  fetchImpl: TodoistFetch = (url, each) => fetch(url, each),
): Promise<unknown> {
  const url = new URL(path, TODOIST_API)

  if (url.origin !== TODOIST_API) throw new TodoistError(400, 'wrong_host')
  let res: Response

  try {
    res = await fetchImpl(url.toString(), {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new TodoistError(0, 'unreachable')
  }
  if (res.status === 204) return null
  const json: unknown = await res.json().catch(() => null)

  if (!res.ok) throw new TodoistError(res.status, reasonOf(json))

  return json
}
