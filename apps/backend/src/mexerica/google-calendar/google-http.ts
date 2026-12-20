// The one HTTP door to Google's fixed hosts: every call takes the fetch to use, so tests run
// against a simulated Google, and redirects are never followed.
export type GoogleFetch = (url: string, init: RequestInit) => Promise<Response>

export const TIMEOUT_MS = 15_000

export const defaultFetch: GoogleFetch = (url, init) => fetch(url, init)

/** Google refused or did not answer. `invalid_grant` means the person must connect again. */
export class GoogleCalendarError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
  ) {
    super(`Google answered ${String(status)} (${reason})`)
    this.name = 'GoogleCalendarError'
  }
}

export async function call(
  accessToken: string,
  method: string,
  url: string,
  body: unknown,
  fetchImpl: GoogleFetch,
  headers: Record<string, string> = {},
): Promise<unknown> {
  let res: Response

  try {
    res = await fetchImpl(url, {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new GoogleCalendarError(0, 'unreachable')
  }
  if (res.status === 204) return null
  const json = (await res.json().catch(() => null)) as {
    error?: { errors?: { reason?: string }[]; status?: string }
  } | null

  if (!res.ok) {
    const reason = json?.error?.errors?.[0]?.reason ?? json?.error?.status ?? 'error'

    throw new GoogleCalendarError(res.status, reason)
  }

  return json
}
