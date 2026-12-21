import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

import { Agent, fetch as undiciFetch } from 'undici'

const MAX_RESPONSE = 1_000_000
const CALL_TIMEOUT_MS = 20_000

/** The address a name was checked to resolve to, which the connection must use. */
export type Pin = { address: string; family: 4 | 6 }
export type TransportRequest = {
  url: string
  method: string
  headers: Record<string, string>
  body?: string
  pin?: Pin
}
export type TransportResponse = { status: number; headers: [string, string][]; body: Buffer }
export type Transport = (request: TransportRequest) => Promise<TransportResponse>
export type Resolver = (host: string) => Promise<{ address: string; family: number }[]>

export const isPrivateAddress = (address: string) =>
  /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/u.test(
    address,
  ) || /^(::1?$|f[cd]|fe[89ab]|::ffff:)/iu.test(address)

/** The first address of a name, or null when it has none or any of them is not a public one. */
export async function resolvePublic(
  host: string,
  resolve: Resolver = (name) => lookup(name, { all: true }),
): Promise<Pin | null> {
  const addresses = await resolve(host)
  const first = addresses[0]

  if (!first || addresses.some(({ address }) => isPrivateAddress(address))) return null

  return { address: first.address, family: first.family === 6 ? 6 : 4 }
}

type LookupCallback = (
  error: Error | null,
  address: string | { address: string; family: number }[],
  family?: number,
) => void

/** A `lookup` for the connection that answers the checked address whatever it is asked. */
export const pinLookup =
  (pin: Pin) =>
  (_host: string, options: { all?: boolean } | undefined, callback: LookupCallback) => {
    if (options?.all) callback(null, [{ address: pin.address, family: pin.family }])
    else callback(null, pin.address, pin.family)
  }

/**
 * Never follows a redirect, never waits past the deadline, never reads past the cap, and
 * connects to the address that was checked while the name still serves the host and the
 * certificate.
 */
export const fetchTransport: Transport = async ({ url, method, headers, body, pin }) => {
  const dispatcher = pin ? new Agent({ connect: { lookup: pinLookup(pin) as never } }) : undefined

  try {
    const response = await undiciFetch(url, {
      method,
      headers,
      body,
      dispatcher,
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
  } finally {
    void dispatcher?.close()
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
  /** Only the registered prefix the request matched: never the path asked for, nor its query. */
  path: string
  result: string
  /** The size of the answer, once there is one. */
  bytes?: number
}

/** One JSON line per entry in a file only its owner reads; a write that fails throws. */
export const fileAudit = (file: () => string) => (entry: AuditEntry) => {
  mkdirSync(path.dirname(file()), { recursive: true, mode: 0o700 })
  appendFileSync(file(), `${JSON.stringify(entry)}\n`, { mode: 0o600 })
}

/** A new record of a call; the path is only ever the registered prefix that matched. */
export const entryFor = (
  grant: { agent: string; conversation?: string },
  at: number,
  [credential, destination, method, path]: [string, string, string, string],
): AuditEntry => ({
  id: randomUUID(),
  at: new Date(at).toISOString(),
  agent: grant.agent,
  conversation: grant.conversation ?? null,
  credential,
  destination,
  method,
  path,
  result: '',
})
