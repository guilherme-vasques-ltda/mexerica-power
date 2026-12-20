// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Bounded upstream HTTP read helper for server-side connector read proxies (MEP-900).
import { AppError } from '@/lib/errors'

export const UPSTREAM_READ_TIMEOUT_MS = 30_000
export const MAX_UPSTREAM_READ_BYTES = 10 * 1024 * 1024

const swallow = () => null

async function readBoundedText(res: Response, errorCode: string): Promise<string> {
  const headerLen = Number(res.headers.get('content-length'))

  if (Number.isFinite(headerLen) && headerLen > MAX_UPSTREAM_READ_BYTES) {
    await res.body?.cancel().catch(swallow)
    throw new AppError(413, errorCode, 'Upstream response exceeds 10 MB limit')
  }
  if (!res.body) {
    const text = await res.text()

    if (Buffer.byteLength(text, 'utf8') > MAX_UPSTREAM_READ_BYTES) {
      throw new AppError(413, errorCode, 'Upstream response exceeds 10 MB limit')
    }

    return text
  }
  const reader = res.body.getReader() as ReadableStreamDefaultReader<Uint8Array>
  const chunks: Uint8Array[] = []
  let total = 0

  for (;;) {
    const step = await reader.read()

    if (step.done) break
    const chunk = step.value

    total += chunk.byteLength
    if (total > MAX_UPSTREAM_READ_BYTES) {
      await reader.cancel().catch(swallow)
      throw new AppError(413, errorCode, 'Upstream response exceeds 10 MB limit')
    }
    chunks.push(chunk)
  }

  return Buffer.concat(chunks).toString('utf8')
}

export async function fetchBoundedReadJson(
  url: string,
  headers: Record<string, string>,
  errorCode: string,
): Promise<unknown> {
  let res: Response

  try {
    res = await fetch(url, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(UPSTREAM_READ_TIMEOUT_MS),
    })
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new AppError(504, errorCode, 'Upstream read request timed out')
    }
    throw err
  }
  if (res.status >= 300 && res.status < 400) {
    await res.body?.cancel().catch(swallow)
    throw new AppError(502, errorCode, `Upstream redirect (${String(res.status)}) is not followed`)
  }
  const text = await readBoundedText(res, errorCode)
  let data: unknown = text

  try {
    data = text ? (JSON.parse(text) as unknown) : null
  } catch {
    // Preserve non-JSON bodies (e.g. Drive plain-text/CSV exports).
  }
  if (!res.ok) {
    throw new AppError(502, errorCode, `Upstream provider returned ${String(res.status)}`, {
      upstreamStatus: res.status,
      data,
    })
  }

  return data
}
