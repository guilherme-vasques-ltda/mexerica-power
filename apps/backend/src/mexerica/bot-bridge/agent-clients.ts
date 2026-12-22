/**
 * The official APIs of the external agents reached by `api` (see providers.ts): Capy (its
 * Captains) and Devin. Fixed hosts only; the person's key goes in the Authorization header and
 * nowhere else. Every call is a plain request the person could make with their own key.
 */
export type AgentProvider = 'capy' | 'devin'
export type Remote = { id: string; name: string; description?: string }
export type Incoming = { id: string; text: string }
export type AgentAccount = { key: string; org?: string }
export type Thread = { remoteId?: string; cursor?: string }

export class AgentApiError extends Error {
  constructor(
    readonly kind: 'unauthorized' | 'unavailable' | 'rejected',
    readonly status?: number,
  ) {
    super(`Agent API ${kind}`)
  }
}

const CAPY = 'https://api.capy.ai/api/v1'
const DEVIN = 'https://api.devin.ai/v3'
const TIMEOUT_MS = 15_000

/** Text kept from one remote message; longer answers are cut with a note. */
export const AGENT_TEXT_LIMIT = 8000

async function call<T>(url: string, key: string, body?: unknown, maxBytes?: number): Promise<T> {
  let response: Response

  try {
    response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      redirect: 'error',
      headers: {
        authorization: `Bearer ${key}`,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new AgentApiError('unavailable')
  }
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel()
    throw new AgentApiError('unauthorized', response.status)
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new AgentApiError(
      response.status >= 500 || response.status === 429 ? 'unavailable' : 'rejected',
      response.status,
    )
  }

  return (await (maxBytes ? readBoundedJson(response, maxBytes) : response.json()).catch(() => {
    throw new AgentApiError('unavailable')
  })) as T
}

async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const reader = response.body?.getReader()

  if (!reader) throw new Error('Missing response')
  const decoder = new TextDecoder()
  let total = 0
  let text = ''

  try {
    while (true) {
      const chunk = await reader.read()

      if (chunk.done) return JSON.parse(text + decoder.decode()) as unknown
      const value: unknown = chunk.value

      if (!(value instanceof Uint8Array)) throw new Error('Invalid response')
      total += value.byteLength
      if (total > maxBytes) throw new Error('Response too large')
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

const clip = (text: string) =>
  text.length > AGENT_TEXT_LIMIT ? `${text.slice(0, AGENT_TEXT_LIMIT - 1)}…` : text
const segment = (value: string) => encodeURIComponent(value)

export function readCapy(path: `/${string}`, key: string) {
  return call<unknown>(`${CAPY}${path}`, key, undefined, 2 * 1024 * 1024)
}

export function sendCapy(
  path: `/threads/${string}/message`,
  key: string,
  text: string,
  clientKey: string,
) {
  return call<unknown>(`${CAPY}${path}`, key, { text, clientKey, delivery: 'queue' }, 4096)
}

export type AgentClient = {
  /** Whether the key (and organization) works, before it is saved. */
  check(account: AgentAccount): Promise<void>
  /** Who the person can talk to: their Captains, or Devin itself. */
  remotes(account: AgentAccount): Promise<Remote[]>
  /**
   * Sends one message; `clientKey` makes a retry land once. Returns the remote id and, when the
   * remote has a history, the sent message's place in it: reading starts there.
   */
  send(account: AgentAccount, thread: Thread, text: string, clientKey: string): Promise<Sent>
  /**
   * The remote's answers after the cursor, oldest first, the cursor to keep, and whether the
   * remote itself stopped with an error (a Captain that failed, a Devin session in error).
   */
  read(account: AgentAccount, thread: Thread): Promise<Read>
}

export type Sent = { remoteId: string; cursor?: string }
export type Read = { items: Incoming[]; cursor?: string; stopped?: boolean }

type CapyMessage = { id: string; source: string; text?: string }
type CapyPage = { items: CapyMessage[]; cursor: string | null; beforeCursor?: string | null }

const capy: AgentClient = {
  async check({ key }) {
    await call(`${CAPY}/captains?limit=1`, key)
  },
  async remotes({ key }) {
    const found: Remote[] = []
    let cursor: string | null = null

    for (let page = 0; page < 5; page++) {
      const query: string = cursor ? `?limit=100&cursor=${segment(cursor)}` : '?limit=100'
      const list: {
        items: {
          id: string
          name?: string
          title?: string | null
          description?: string | null
          archived?: boolean
        }[]
        cursor: string | null
      } = await call(`${CAPY}/captains${query}`, key)

      for (const item of list.items)
        if (typeof item.id === 'string' && !item.archived)
          found.push({
            id: item.id,
            name: (item.name ?? item.title ?? 'Captain').slice(0, 80),
            ...(item.description ? { description: item.description.slice(0, 140) } : {}),
          })
      cursor = list.cursor
      if (!cursor) break
    }

    return found
  },
  async send({ key }, { remoteId }, text, clientKey) {
    if (!remoteId) throw new AgentApiError('rejected')
    const receipt = await call<{ id?: unknown }>(
      `${CAPY}/threads/${segment(remoteId)}/message`,
      key,
      { text, clientKey, delivery: 'queue' },
    )

    if (typeof receipt.id !== 'string' || !receipt.id) throw new AgentApiError('unavailable')

    return { remoteId, cursor: receipt.id }
  },
  async read({ key }, { remoteId, cursor }) {
    // Only what comes after the person's first message here: the Captain's history stays in Capy.
    if (!remoteId || !cursor) return { items: [] }
    const [page, thread] = await Promise.all([
      call<CapyPage>(
        `${CAPY}/threads/${segment(remoteId)}/messages?limit=200&after=${segment(cursor)}`,
        key,
      ),
      call<{ status?: unknown }>(`${CAPY}/threads/${segment(remoteId)}`, key),
    ])

    return {
      items: page.items
        .filter((item) => item.source === 'assistant' && item.text?.trim())
        .map((item) => ({ id: item.id, text: clip(item.text!.trim()) })),
      cursor: page.cursor ?? page.items.at(-1)?.id ?? cursor,
      ...(thread.status === 'failed' ? { stopped: true } : {}),
    }
  },
}

type DevinMessage = { event_id: string; message?: string; source?: string }
type DevinPage = { items: DevinMessage[]; end_cursor?: string | null }

const devin: AgentClient = {
  async check({ key, org }) {
    if (!org) throw new AgentApiError('rejected')
    await call(`${DEVIN}/organizations/${segment(org)}/sessions?first=1`, key)
  },
  remotes: async () => [{ id: 'devin', name: 'Devin' }],
  async send({ key, org }, { remoteId }, text, clientKey) {
    if (!org) throw new AgentApiError('rejected')
    const base = `${DEVIN}/organizations/${segment(org)}/sessions`

    if (remoteId) {
      await call(`${base}/${segment(remoteId)}/messages`, key, { message: text })

      return { remoteId }
    }
    const session = await call<{ session_id?: string }>(base, key, {
      prompt: text,
      title: 'Mexerica',
      tags: [`mexerica-${clientKey.slice(0, 36)}`],
    })

    if (typeof session.session_id !== 'string') throw new AgentApiError('unavailable')

    // A new Devin session starts empty: its first message is the person's.
    return { remoteId: session.session_id }
  },
  async read({ key, org }, { remoteId, cursor }) {
    if (!remoteId || !org) return { items: [] }
    const session = `${DEVIN}/organizations/${segment(org)}/sessions/${segment(remoteId)}`
    const after = cursor ? `&after=${segment(cursor)}` : ''
    const [page, state] = await Promise.all([
      call<DevinPage>(`${session}/messages?first=100${after}`, key),
      call<{ status?: unknown }>(session, key),
    ])

    return {
      items: page.items
        .filter((item) => item.source === 'devin' && item.message?.trim())
        .map((item) => ({ id: item.event_id, text: clip(item.message!.trim()) })),
      cursor: page.end_cursor ?? cursor,
      ...(state.status === 'error' ? { stopped: true } : {}),
    }
  },
}

export const agentClients: Record<AgentProvider, AgentClient> = { capy, devin }
