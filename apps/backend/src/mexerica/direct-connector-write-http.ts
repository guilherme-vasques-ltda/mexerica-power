// Upstream HTTP write helper for the server-side connector write proxies (MEP-900).
import { AppError } from '@/lib/errors'

export async function forwardJson(
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
  errorCode: string,
): Promise<{ status: number; data: unknown }> {
  const res = await fetch(url, init)
  const text = await res.text()
  let data: unknown = text

  try {
    data = text ? (JSON.parse(text) as unknown) : null
  } catch {
    // Non-JSON upstream error body preserved as string.
  }
  if (!res.ok) {
    throw new AppError(502, errorCode, `Upstream provider returned ${String(res.status)}`, {
      upstreamStatus: res.status,
      data,
    })
  }

  return { status: res.status, data }
}
