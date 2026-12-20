import {
  isChromeTool,
  isRecord,
  opaque,
  validChromeArgs,
} from '../src/mexerica/chrome-agent/arguments.ts'
import { MAX_ORIGINS } from '../src/mexerica/chrome-agent/contract.ts'

import { chrome } from './chrome-api.ts'

import type { ChromeCommand, PairResponse } from '../src/mexerica/chrome-agent/contract.ts'

export const SESSION_KEY = 'mexericaSession'
const INSTALL_KEY = 'mexericaInstallation'

export const POLL_ALARM = 'mexericaConnection'
export type Connection = PairResponse & { port: number }

export async function post(
  port: number,
  path: string,
  value: Record<string, unknown>,
  token?: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(path === 'pair' ? 60_000 : 7000)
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

  if (!response.ok) throw new Error('Bridge unavailable')

  return response.status === 204 ? undefined : ((await response.json()) as unknown)
}

export async function pair(
  invite: string,
  origins: string[],
  signal: AbortSignal,
): Promise<Connection> {
  const fields = /^([1-9]\d{0,4})\.([\w-]{43})$/.exec(invite.trim())
  const port = Number(fields?.[1])

  if (!fields || port > 65535 || !origins.length || origins.length > MAX_ORIGINS)
    throw new Error('Invalid invitation')
  const stored = await chrome.storage.local.get([INSTALL_KEY])
  const installationId =
    typeof stored[INSTALL_KEY] === 'string' ? stored[INSTALL_KEY] : crypto.randomUUID()

  await chrome.storage.local.set({ [INSTALL_KEY]: installationId })
  const raw = await post(
    port,
    'pair',
    {
      secret: fields[2],
      extensionId: chrome.runtime.id,
      installationId,
      origins,
    },
    undefined,
    signal,
  )

  if (
    !isRecord(raw) ||
    raw.version !== 1 ||
    typeof raw.connectionId !== 'string' ||
    typeof raw.token !== 'string' ||
    typeof raw.expiresAt !== 'number' ||
    raw.expiresAt <= Date.now() ||
    !isRecord(raw.policy)
  )
    throw new Error('Invalid pairing response')

  return { ...(raw as PairResponse), port }
}

export function validCommand(raw: unknown, connectionId: string): raw is ChromeCommand {
  return (
    isRecord(raw) &&
    raw.version === 1 &&
    raw.connectionId === connectionId &&
    opaque(raw.id) &&
    opaque(raw.leaseId) &&
    typeof raw.session === 'string' &&
    typeof raw.turn === 'string' &&
    typeof raw.sequence === 'number' &&
    Number.isSafeInteger(raw.sequence) &&
    raw.sequence > 0 &&
    typeof raw.deadline === 'number' &&
    Number.isSafeInteger(raw.deadline) &&
    raw.deadline > Date.now() &&
    raw.deadline <= Date.now() + 10_000 &&
    isChromeTool(raw.tool) &&
    validChromeArgs(raw.tool, raw.arguments)
  )
}
