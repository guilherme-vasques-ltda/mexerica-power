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

async function call<T>(url: string, key: string, body?: unknown): Promise<T> {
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

  return (await response.json().catch(() => {
    throw new AgentApiError('unavailable')
  })) as T
}

const clip = (text: string) =>
  text.length > AGENT_TEXT_LIMIT ? `${text.slice(0, AGENT_TEXT_LIMIT - 1)}…` : text
const segment = (value: string) => encodeURIComponent(value)

export type AgentClient = {
  /** Whether the key (and organization) works, before it is saved. */
  check(account: AgentAccount): Promise<void>
  /** Who the person can talk to: their Captains, or Devin itself. */
  remotes(account: AgentAccount): Promise<Remote[]>
  /** Where reading starts, so an existing history is not copied into the chat. */
  start(account: AgentAccount, remoteId: string | undefined): Promise<string | undefined>
  /** Sends one message; `clientKey` makes a retry land once. Returns the remote id when new. */
  send(account: AgentAccount, thread: Thread, text: string, clientKey: string): Promise<string>
  /** The remote's answers after the cursor, oldest first, and the cursor to keep. */
  read(account: AgentAccount, thread: Thread): Promise<{ items: Incoming[]; cursor?: string }>
}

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
  async start({ key }, remoteId) {
    if (!remoteId) return undefined
    const base = `${CAPY}/threads/${segment(remoteId)}/messages?limit=200`
    let page = await call<CapyPage>(base, key)
    let last = page.items.at(-1)?.id

    // Reading starts after the newest message: a Captain's history is not copied into the chat.
    // Without reaching the end, the chat is not opened, so no older answer is taken as new.
    for (let step = 0; page.cursor && step < 25; step++) {
      last = page.cursor
      page = await call<CapyPage>(`${base}&after=${segment(page.cursor)}`, key)
      last = page.items.at(-1)?.id ?? last
    }

    if (page.cursor) throw new AgentApiError('unavailable')

    return last
  },
  async send({ key }, { remoteId }, text, clientKey) {
    if (!remoteId) throw new AgentApiError('rejected')
    await call(`${CAPY}/threads/${segment(remoteId)}/message`, key, {
      text,
      clientKey,
      delivery: 'queue',
    })

    return remoteId
  },
  async read({ key }, { remoteId, cursor }) {
    if (!remoteId) return { items: [] }
    const after = cursor ? `?after=${segment(cursor)}` : ''
    const page = await call<CapyPage>(`${CAPY}/threads/${segment(remoteId)}/messages${after}`, key)

    return {
      items: page.items
        .filter((item) => item.source === 'assistant' && item.text?.trim())
        .map((item) => ({ id: item.id, text: clip(item.text!.trim()) })),
      cursor: page.cursor ?? page.items.at(-1)?.id ?? cursor,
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
  // A new Devin session starts empty: its first message is the person's.
  start: async () => undefined,
  async send({ key, org }, { remoteId }, text, clientKey) {
    if (!org) throw new AgentApiError('rejected')
    const base = `${DEVIN}/organizations/${segment(org)}/sessions`

    if (remoteId) {
      await call(`${base}/${segment(remoteId)}/messages`, key, { message: text })

      return remoteId
    }
    const session = await call<{ session_id?: string }>(base, key, {
      prompt: text,
      title: 'Mexerica',
      tags: [`mexerica-${clientKey.slice(0, 36)}`],
    })

    if (typeof session.session_id !== 'string') throw new AgentApiError('unavailable')

    return session.session_id
  },
  async read({ key, org }, { remoteId, cursor }) {
    if (!remoteId || !org) return { items: [] }
    const page = await call<DevinPage>(
      `${DEVIN}/organizations/${segment(org)}/sessions/${segment(remoteId)}/messages?first=100${
        cursor ? `&after=${segment(cursor)}` : ''
      }`,
      key,
    )

    return {
      items: page.items
        .filter((item) => item.source === 'devin' && item.message?.trim())
        .map((item) => ({ id: item.event_id, text: clip(item.message!.trim()) })),
      cursor: page.end_cursor ?? cursor,
    }
  },
}

export const agentClients: Record<AgentProvider, AgentClient> = { capy, devin }
