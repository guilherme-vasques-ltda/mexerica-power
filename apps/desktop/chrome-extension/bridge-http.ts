export class BridgeResponseError extends Error {
  readonly status: number

  constructor(status: number) {
    super('Bridge unavailable')
    this.status = status
  }
}

export async function post(
  port: number,
  path: string,
  value: Record<string, unknown>,
  token?: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(path === 'pair' || path === 'page/pair' ? 60_000 : 7000)
  const response = await fetch(`http://127.0.0.1:${String(port)}/v1/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ ...value, version: 1 }),
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })

  if (!response.ok) throw new BridgeResponseError(response.status)

  return response.status === 204 ? undefined : ((await response.json()) as unknown)
}
