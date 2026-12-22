// The accounts a person already connected to Mexerica Plugins, and the one way E-mail asks a provider for something.
import { composioPostOnce } from '@/lib/composio'
import { AppError } from '@/lib/errors'
import { composioUserId } from '@/lib/personal-credentials/composio'
import { personalCredentials } from '@/models'

import { mailErrors } from './errors'
import { NETWORK_TIMEOUT_MS } from './network'

import type { PluginRow } from './accounts'
import type { MailRun, MailScope } from './plugin'

export type PluginPost = typeof composioPostOnce
export type PluginRequest = {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  path: string
  query?: Record<string, string>
  headers?: Record<string, string>
  body?: unknown
  /** Sent as it is instead of `body`. */
  text?: string
}
/** `status` is the provider's own, or null when the request was refused before it got there. */
export type PluginAnswer = { status: number | null; refusal: number; data: unknown }
export type PluginOperation = 'read' | 'send'
type Owner = Pick<PluginRow, 'teamId' | 'ownerUserId' | 'address'>
type Provider = {
  provider: PluginRow['provider']
  api: string
  /** Throws while the provider is switched off for the person. */
  allow: (asker: MailScope & { accountId: string }, operation: PluginOperation) => Promise<void>
  reconnect: () => AppError
  unreachable: () => AppError
}

/** Only this person's, connected in this team, and never one that waits to be connected again. */
async function connections({ teamId, userId }: MailScope, provider: PluginRow['provider']) {
  const found = await personalCredentials()
    .find(
      {
        userId,
        teamId,
        provider,
        composioAccountId: { $exists: true },
        reconnectRequiredAt: { $exists: false },
      },
      { projection: { login: 1, composioAccountId: 1 } },
    )
    .sort({ updatedAt: -1 })
    .toArray()

  // Without an address the account was never identified, so it cannot be named here.
  return found.flatMap(({ _id, login, composioAccountId }) =>
    composioAccountId && login.includes('@')
      ? [{ id: _id.toHexString(), address: login.toLowerCase(), composioAccountId }]
      : [],
  )
}

export const pluginAddresses = async (
  scope: MailScope,
  provider: PluginRow['provider'],
): Promise<string[]> => [
  ...new Set((await connections(scope, provider)).map(({ address }) => address)),
]

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parsed(data: unknown): unknown {
  if (typeof data !== 'string') return data
  try {
    return JSON.parse(data) as unknown
  } catch {
    return data
  }
}

const parameters = (values: Record<string, string> = {}, type: 'query' | 'header') =>
  Object.entries(values).map(([name, value]) => ({ name, value, type }))

export function createPluginConnection(
  { provider, api, allow, reconnect, unreachable }: Provider,
  post: PluginPost = composioPostOnce,
) {
  /**
   * One request, never repeated. The connection is looked up each time, so one removed, or switched
   * off for the person, stops here at once.
   */
  async function request(
    row: Owner,
    { signal }: Pick<MailRun, 'signal'>,
    { method, path, query, headers, body, text }: PluginRequest,
    operation: PluginOperation = 'read',
    timeoutMs = NETWORK_TIMEOUT_MS,
  ): Promise<PluginAnswer> {
    const scope = { teamId: row.teamId, userId: row.ownerUserId }
    const connection = (await connections(scope, provider)).find(
      ({ address }) => address === row.address,
    )

    if (!connection) throw reconnect()
    await allow({ ...scope, accountId: connection.id }, operation)
    const added = [...parameters(query, 'query'), ...parameters(headers, 'header')]
    const { status, json } = await post(
      '/tools/execute/proxy',
      JSON.stringify({
        connected_account_id: connection.composioAccountId,
        user_id: composioUserId(scope.teamId, scope.userId),
        endpoint: `${api}${path}`,
        method,
        ...(body === undefined ? {} : { body }),
        ...(text === undefined
          ? {}
          : {
              binary_body: {
                base64: Buffer.from(text).toString('base64'),
                content_type: 'text/plain',
              },
            }),
        ...(added.length ? { parameters: added } : {}),
      }),
      timeoutMs,
      signal,
    )

    if (status < 200 || status >= 300 || !isRecord(json) || typeof json.status !== 'number')
      return { status: null, refusal: status, data: undefined }

    return { status: json.status, refusal: json.status, data: parsed(json.data) }
  }

  /** A request whose answer matters only when the provider accepted it. */
  async function ask(
    row: Owner,
    run: Pick<MailRun, 'signal'>,
    what: PluginRequest,
  ): Promise<Record<string, unknown>> {
    let answer: PluginAnswer

    try {
      answer = await request(row, run, what)
    } catch (error) {
      if (error instanceof AppError) throw error
      throw unreachable()
    }
    const { status, refusal, data } = answer

    if (status !== null && status >= 200 && status < 300) return isRecord(data) ? data : {}
    if (refusal === 429) throw mailErrors.busy()
    if (status === 401 || (status === null && (refusal === 404 || refusal === 410)))
      throw reconnect()
    if (status === 400 || status === 404) throw mailErrors.notFound()
    throw unreachable()
  }

  return { request, ask }
}

/** What an answer to the one request that sends says about the message. */
export function sentState({ status, refusal }: PluginAnswer): 'taken' | 'refused' | 'uncertain' {
  if (status !== null && status >= 200 && status < 300) return 'taken'

  return refusal >= 400 && refusal < 500 && refusal !== 408 ? 'refused' : 'uncertain'
}

/** Refused here, before anything left; any other failure may have come after the provider took it. */
export const failedState = (error: unknown): 'refused' | 'uncertain' =>
  error instanceof AppError && error.code.startsWith('mail_') ? 'refused' : 'uncertain'
