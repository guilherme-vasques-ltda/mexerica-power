import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const MAX_RESPONSE = 1_000_000
const CALL_TIMEOUT_MS = 20_000

export type TransportRequest = {
  url: string
  method: string
  headers: Record<string, string>
  body?: string
}
export type TransportResponse = { status: number; headers: [string, string][]; body: Buffer }
export type Transport = (request: TransportRequest) => Promise<TransportResponse>

/** Never follows a redirect, never waits past the deadline, never reads past the cap. */
export const fetchTransport: Transport = async ({ url, method, headers, body }) => {
  const response = await fetch(url, {
    method,
    headers,
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  })
  const chunks: Buffer[] = []
  let size = 0

  for await (const chunk of response.body ?? []) {
    const part = Buffer.from(chunk as Uint8Array)

    size += part.length
    chunks.push(part)
    if (size > MAX_RESPONSE) break
  }

  return {
    status: response.status,
    headers: [...response.headers.entries()],
    body: Buffer.concat(chunks).subarray(0, MAX_RESPONSE),
  }
}

export type AuditEntry = {
  id: string
  at: string
  agent: string
  conversation: string | null
  credential: string
  destination: string
  method: string
  path: string
  result: string
}

/** One JSON line per entry in a file only its owner reads; a write that fails throws. */
export const fileAudit = (file: () => string) => (entry: AuditEntry) => {
  mkdirSync(path.dirname(file()), { recursive: true, mode: 0o700 })
  appendFileSync(file(), `${JSON.stringify(entry)}\n`, { mode: 0o600 })
}
