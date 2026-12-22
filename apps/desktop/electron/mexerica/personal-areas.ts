import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

export type AreaScope = { teamId: string; userId: string; server: string }
export type AreaReply = { ok: true; value: unknown } | { ok: false; status: number; code?: string }

const identity = /^[a-f0-9]{24}$/iu

/** One request for one person's private area, refused unless it is still the signed-in account. */
export async function areaRequest(
  area: 'personal-people' | 'personal-notes',
  scope: AreaScope,
  path: string,
  body?: unknown,
  timeoutMs = 20_000,
): Promise<AreaReply> {
  if (!scope || !identity.test(scope.teamId) || !identity.test(scope.userId))
    return { ok: false, status: 404 }

  let account

  try {
    account = await signedIn()
  } catch {
    return { ok: false, status: 401 }
  }
  if (scope.server !== account.api || scope.userId !== account.userId)
    return { ok: false, status: 404 }

  try {
    const response = await fetch(`${account.api}/teams/${scope.teamId}/${area}/v1/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${account.token}`,
        'X-Mexerica-Expected-User': scope.userId,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: accountSignal(account, timeoutMs),
      cache: 'no-store',
      redirect: 'error',
    })

    if (response.ok) {
      const value: unknown = await response.json()

      stillCurrent(account)

      return { ok: true, value }
    }
    const failure = (await response.json().catch(() => null)) as {
      error?: { code?: unknown }
    } | null

    stillCurrent(account)

    return {
      ok: false,
      status: response.status,
      code: typeof failure?.error?.code === 'string' ? failure.error.code : undefined,
    }
  } catch {
    return { ok: false, status: account.signal.aborted ? 401 : 0 }
  }
}
