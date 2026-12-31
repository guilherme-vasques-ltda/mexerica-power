// A simulated Slack for the suites: the Web API behind an injected fetch, and signed deliveries.
// No real service is called and every name here is invented.
import { createHmac } from 'node:crypto'

import type { InboxFetch } from '../types'

export const SIGNING_SECRET = 'inbox-signing-secret'

export type FakeChannel = {
  name: string
  private?: boolean
  sharedTeamIds?: string[]
  /** Shared with another company. */
  external?: boolean
  /** When set, only these users see it: what a guest or a private channel looks like. */
  only?: string[]
}

export type FakeMessage = {
  ts: string
  thread_ts?: string
  user: string
  text: string
  metadata?: unknown
}

/** As Slack does it: the parent always first, then oldest to newest inside the bounds. */
function page([parent, ...replies]: FakeMessage[], params: URLSearchParams) {
  const bound = (name: string) => (params.has(name) ? Number(params.get(name)) : undefined)
  const [oldest, latest, limit] = [bound('oldest'), bound('latest'), bound('limit') ?? 1000]
  const inclusive = params.get('inclusive') === 'true'
  const inside = replies.filter(({ ts }) => {
    const at = Number(ts)

    if (oldest !== undefined && (at < oldest || (at === oldest && !inclusive))) return false

    return latest === undefined || at < latest || (at === latest && inclusive)
  })
  const all = parent ? [parent, ...inside] : []

  return { messages: all.slice(0, limit), has_more: all.length > limit }
}

/** History comes newest first, strictly inside the bounds. */
function newest(messages: FakeMessage[], params: URLSearchParams) {
  const [oldest, latest] = [Number(params.get('oldest') ?? 0), Number(params.get('latest') ?? 1e12)]
  const inside = messages.filter(({ ts }) => Number(ts) > oldest && Number(ts) < latest).reverse()
  const limit = Number(params.get('limit') ?? 1000)

  return { messages: inside.slice(0, limit), has_more: inside.length > limit }
}

export function fakeSlack(now: () => number = Date.now) {
  const tokens = new Map<string, { team: string; user: string }>()
  const channels = new Map<string, FakeChannel>()
  const threads = new Map<string, FakeMessage[]>()
  /** Top-level messages of each channel, oldest first. */
  const history = new Map<string, FakeMessage[]>()
  const calls: { method: string; user?: string }[] = []
  /** What was posted, as sent. */
  const posted: URLSearchParams[] = []
  /**
   * Method to what it answers instead: an HTTP 429, a dead network or a Slack error. `lost`: a post
   * is kept and the answer never arrives.
   */
  const failing = new Map<string, string>()
  let issued = 0

  const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers })
  const ok = (body: object) => reply({ ok: true, ...body })
  const no = (error: string) => reply({ ok: false, error })

  const fetch: InboxFetch = async (url, init) => {
    const method = url.slice('https://slack.com/api/'.length)
    const params = new URLSearchParams(init.body as string)
    const bearer = (init.headers as Record<string, string>).authorization?.slice('Bearer '.length)
    const holder = bearer ? tokens.get(bearer) : undefined

    calls.push({ method, user: holder?.user })
    const failure = failing.get(method)

    if (failure === 'network') throw new Error('offline')
    if (failure === '429') return reply({}, 429, { 'retry-after': '30' })
    if (failure && failure !== 'lost') return no(failure)
    if (method === 'oauth.v2.access') {
      const [team, user, write] = params.get('code')!.split(':') as [string, string, string?]
      const token = `xoxp-${++issued}`

      tokens.set(token, { team, user })

      return ok({
        team: { id: team, name: `Workspace ${team}` },
        authed_user: {
          id: user,
          access_token: token,
          token_type: 'user',
          scope: `channels:history,channels:read,users:read${write ? ',chat:write' : ''}`,
        },
      })
    }
    if (!holder) return no('invalid_auth')
    if (method === 'auth.revoke') {
      tokens.delete(bearer!)

      return ok({ revoked: true })
    }
    if (method === 'users.info') {
      const id = params.get('user')!

      return ok({ user: { id, name: id.toLowerCase(), profile: { real_name: `Person ${id}` } } })
    }
    if (method === 'auth.test') {
      return ok({ url: `https://${holder.team.toLowerCase()}.slack.com/` })
    }
    const channelId = params.get('channel')!
    const channel = channels.get(channelId)

    if (!channel || (channel.only && !channel.only.includes(holder.user))) {
      return no('channel_not_found')
    }
    if (method === 'conversations.info') {
      return ok({
        channel: {
          id: channelId,
          name: channel.name,
          is_channel: true,
          is_private: channel.private === true,
          shared_team_ids: channel.sharedTeamIds,
          is_ext_shared: channel.external === true,
        },
      })
    }
    if (method === 'chat.postMessage') {
      const thread = threads.get(`${channelId}:${params.get('thread_ts')!}`)

      if (!thread) return no('thread_not_found')
      const metadata = params.get('metadata')

      posted.push(params)
      const ts = (now() / 1000).toFixed(6)

      thread.push({
        ts,
        thread_ts: params.get('thread_ts')!,
        user: holder.user,
        text: params.get('text')!,
        ...(metadata && { metadata: JSON.parse(metadata) as unknown }),
      })
      if (failure === 'lost') throw new Error('the answer was lost')

      return ok({ ts })
    }
    if (method === 'chat.getPermalink') {
      const ts = params.get('message_ts')!.replace('.', '')

      return ok({ permalink: `https://example.slack.com/archives/${channelId}/p${ts}` })
    }
    if (method === 'conversations.history') {
      return ok(newest(history.get(channelId) ?? [], params))
    }
    if (method === 'conversations.replies') {
      return ok(page(threads.get(`${channelId}:${params.get('ts')!}`) ?? [], params))
    }

    return no('unknown_method')
  }

  return {
    fetch,
    calls,
    channels,
    threads,
    history,
    posted,
    failing,
    tokens,
    count: (method: string) => calls.filter((call) => call.method === method).length,
  }
}

export function signed(body: string, { secret = SIGNING_SECRET, at = Date.now() } = {}) {
  const timestamp = String(Math.floor(at / 1000))
  const signature = createHmac('sha256', secret).update(`v0:${timestamp}:${body}`).digest('hex')

  return {
    'content-type': 'application/json',
    'X-Slack-Request-Timestamp': timestamp,
    'X-Slack-Signature': `v0=${signature}`,
  }
}
