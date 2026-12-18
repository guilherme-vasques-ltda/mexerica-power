import { isJpeg, REPORT_MAX_BYTES } from '../../shared/mexerica/support.ts'
import {
  ADMIN_PARSERS,
  adminPath,
  FIXED_IN,
  parseTicket,
  TICKET_STATUSES,
  xBotStartUrl,
} from '../../src/mexerica/admin/contract.ts'
import { accountFailure, accountSignal, stillCurrent } from '../account-request.ts'
import { agentAccount, AtlasHttpError } from '../agent/http.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'
import { backendFailure, tagRequest } from '../fetch-error.ts'
import { openExternal } from '../main/open-external.ts'

import type { AdminOp, TicketStatus } from '../../src/mexerica/admin/contract.ts'

const TIMEOUT_MS = 20_000
/**
 * The server's admin routes read the session from a cookie only. This is one of the names it
 * always reads, so the panel needs no server setting; the token never reaches the renderer.
 */
const SESSION_COOKIE = 'nuphos_token'

async function adminRequest(path: string, body?: unknown): Promise<Response> {
  const account = await agentAccount()
  const headers: Record<string, string> = {
    cookie: `${SESSION_COOKIE}=${encodeURIComponent(account.token)}`,
    [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }
  const requestId = tagRequest(headers)

  try {
    const response = await fetch(`${account.api}${path}`, {
      headers,
      signal: accountSignal(account, TIMEOUT_MS),
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    })

    stillCurrent(account)

    return response
  } catch (error) {
    throw backendFailure(accountFailure(account, error), path, requestId)
  }
}

async function refusal(response: Response): Promise<AtlasHttpError> {
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string; code?: string }
  } | null

  return new AtlasHttpError(
    body?.error?.message ?? `HTTP ${String(response.status)}`,
    response.status,
    body?.error?.code,
  )
}

/**
 * One admin read. `session` is whether the signed-in person is a server admin: false for a refusal,
 * an old server or no connection, so the panel stays hidden.
 */
export async function readAdmin(op: AdminOp): Promise<unknown> {
  const path = adminPath(op)

  if (op.kind === 'session') {
    try {
      return (await adminRequest(path)).ok
    } catch {
      return false
    }
  }
  const response = await adminRequest(path)

  if (!response.ok) throw await refusal(response)

  return ADMIN_PARSERS[op.kind](await response.json())
}

/** The one change the panel makes: a sent report's state (MEP-991). */
export async function setTicketStatus(id: string, status: TicketStatus, fixedIn?: string) {
  if (
    !/^[0-9a-f]{24}$/u.test(id) ||
    !TICKET_STATUSES.includes(status) ||
    (fixedIn !== undefined && (status !== 'resolved' || !FIXED_IN.test(fixedIn)))
  )
    throw new Error('Invalid change')
  const response = await adminRequest(`/admin/mexerica/support-tickets/${id}/status`, {
    status,
    ...(fixedIn ? { fixedIn } : {}),
  })

  if (!response.ok) throw await refusal(response)
  const ticket = parseTicket(await response.json())

  if (!ticket) throw new Error('Invalid ticket')

  return ticket
}

/** One screenshot of a sent report, shown only when its bytes are a JPEG within 1 MB. */
export async function ticketImage(id: string, index: number): Promise<string> {
  if (!/^[0-9a-f]{24}$/u.test(id) || !Number.isInteger(index) || index < 0 || index > 2)
    throw new Error('Invalid screenshot')
  const response = await adminRequest(`/admin/mexerica/support-tickets/${id}/images/${index}`)

  if (!response.ok) throw await refusal(response)
  const bytes = new Uint8Array(await response.arrayBuffer())

  if (bytes.length > REPORT_MAX_BYTES || !isJpeg(bytes)) throw new Error('Invalid screenshot')

  return `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`
}

/**
 * Opens the browser on the server's one-time link that signs the bot in to X (MEP-1071). The
 * ticket is asked with the app's own admin session, which already passed two-step sign-in.
 */
export async function connectXBot(): Promise<void> {
  const response = await adminRequest('/admin/mexerica/x-bot/connect-ticket', {})

  if (!response.ok) throw await refusal(response)
  const url = xBotStartUrl((await agentAccount()).api, await response.json())

  if (!url) throw new Error('Invalid link')
  await openExternal(url)
}

/** The management panel's IPC channels, spread into the app's (agent-channels.ts). */
export const adminChannels = {
  'mexerica:admin': (_e: unknown, op: AdminOp) => readAdmin(op),
  'mexerica:adminTicketStatus': (_e: unknown, id: string, status: TicketStatus, fixedIn?: string) =>
    setTicketStatus(id, status, fixedIn),
  'mexerica:adminTicketImage': (_e: unknown, id: string, index: number) => ticketImage(id, index),
  'mexerica:adminXBotConnect': () => connectXBot(),
}
