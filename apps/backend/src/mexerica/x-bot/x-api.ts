// The few X API v2 calls the @mexericabot answer needs, with the OAuth 2.0 user context of the
// bot account. Every failure becomes an XApiError whose kind says what the caller should do.
import { createHash, randomBytes } from 'node:crypto'

export const X_API = 'https://api.x.com'
export const X_AUTHORIZE = 'https://x.com/i/oauth2/authorize'
/** The bot account: post, read its mentions, keep a refresh token; likes only when they are on. */
export function botScopes(like: boolean): string[] {
  return [
    'tweet.read',
    'tweet.write',
    'users.read',
    ...(like ? ['like.read', 'like.write'] : []),
    'offline.access',
  ]
}

/** A person linking their X account: who they are, nothing else and nothing kept. */
export const LINK_SCOPES = ['tweet.read', 'users.read']

const TIMEOUT_MS = 10_000

export type XErrorKind =
  /** 429: wait until `retryAt`. */
  | 'rate_limited'
  /** 402 credits depleted, or 429 monthly usage cap: nothing works until someone pays. */
  | 'credits'
  /** 401, or a refresh token X no longer takes: the bot must be connected again. */
  | 'auth'
  /** X said no to this one call (403): the post is not open to the bot, or the call is not on the plan. */
  | 'forbidden'
  /** 403 for a text the bot already posted. */
  | 'duplicate'
  | 'other'

export class XApiError extends Error {
  constructor(
    readonly kind: XErrorKind,
    readonly status: number,
    readonly retryAt?: number,
  ) {
    super(`X API answered ${String(status)} (${kind})`)
  }
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export type XTokens = {
  accessToken: string
  refreshToken: string
  /** Epoch ms. */
  expiresAt: number
}

export type XMention = {
  id: string
  text: string
  authorId?: string
  lang?: string
  createdAt?: string
  repliedTo?: string
}

function retryAt(res: Response, now: number): number {
  const after = Number(res.headers.get('retry-after'))

  if (Number.isFinite(after) && after > 0) return now + after * 1000
  const reset = Number(res.headers.get('x-rate-limit-reset'))

  if (Number.isFinite(reset) && reset > 0) return reset * 1000

  return now + 15 * 60 * 1000
}

/** What a failed answer means, read from the status and X's problem type, never its full body. */
export async function classify(res: Response, now = Date.now()): Promise<XApiError> {
  const body = (await res.json().catch(() => null)) as {
    type?: unknown
    detail?: unknown
    error?: unknown
  } | null
  const type = typeof body?.type === 'string' ? body.type : ''
  const detail = typeof body?.detail === 'string' ? body.detail.toLowerCase() : ''

  if (res.status === 402 || type.endsWith('/credits-depleted') || type.endsWith('/usage-capped'))
    return new XApiError('credits', res.status)
  if (res.status === 429) return new XApiError('rate_limited', 429, retryAt(res, now))
  if (res.status === 401 || body?.error === 'invalid_grant')
    return new XApiError('auth', res.status)
  if (res.status === 403 && detail.includes('duplicate')) return new XApiError('duplicate', 403)
  if (res.status === 403) return new XApiError('forbidden', 403)

  return new XApiError('other', res.status)
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url')

  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

export function authorizeUrl(args: {
  clientId: string
  redirectUri: string
  state: string
  challenge: string
  scopes: readonly string[]
}): string {
  const url = new URL(X_AUTHORIZE)

  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: args.clientId,
    redirect_uri: args.redirectUri,
    scope: args.scopes.join(' '),
    state: args.state,
    code_challenge: args.challenge,
    code_challenge_method: 'S256',
  }).toString()

  return url.toString()
}

export type XClient = ReturnType<typeof xClient>

export function xClient(
  app: { clientId: string; clientSecret: string },
  fetcher: Fetch = fetch,
  now: () => number = Date.now,
) {
  async function call(path: string, init: RequestInit): Promise<Response> {
    const res = await fetcher(`${X_API}${path}`, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    if (!res.ok) throw await classify(res, now())

    return res
  }

  async function token(form: Record<string, string>): Promise<XTokens> {
    const basic = Buffer.from(
      `${encodeURIComponent(app.clientId)}:${encodeURIComponent(app.clientSecret)}`,
    ).toString('base64')
    const res = await fetcher(`${X_API}/2/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    if (!res.ok) {
      const error = await classify(res, now())

      // A refresh or code X refuses (400 invalid_grant) means only a new connection helps.
      throw res.status === 400 ? new XApiError('auth', 400) : error
    }
    const body = (await res.json()) as {
      access_token?: unknown
      refresh_token?: unknown
      expires_in?: unknown
    }

    if (typeof body.access_token !== 'string' || typeof body.refresh_token !== 'string')
      throw new XApiError('auth', res.status)
    const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 7200

    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresAt: now() + expiresIn * 1000,
    }
  }

  const bearer = (accessToken: string, extra?: Record<string, string>) => ({
    Authorization: `Bearer ${accessToken}`,
    ...extra,
  })

  return {
    exchangeCode: (code: string, verifier: string, redirectUri: string) =>
      token({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
        client_id: app.clientId,
      }),

    refresh: (refreshToken: string) =>
      token({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: app.clientId }),

    async me(accessToken: string): Promise<{ id: string; username: string }> {
      const res = await call('/2/users/me', { headers: bearer(accessToken) })
      const body = (await res.json()) as { data?: { id?: unknown; username?: unknown } }

      if (typeof body.data?.id !== 'string' || typeof body.data.username !== 'string')
        throw new XApiError('other', res.status)

      return { id: body.data.id, username: body.data.username }
    },

    /** The bot's mentions since `since`, newest first (an owned read). */
    async mentions(accessToken: string, botId: string, since: Date): Promise<XMention[]> {
      const query = new URLSearchParams({
        start_time: since.toISOString(),
        max_results: '100',
        'tweet.fields': 'author_id,created_at,lang,referenced_tweets',
      })
      const res = await call(`/2/users/${encodeURIComponent(botId)}/mentions?${query.toString()}`, {
        headers: bearer(accessToken),
      })
      const body = (await res.json()) as {
        data?: {
          id?: unknown
          text?: unknown
          author_id?: unknown
          lang?: unknown
          created_at?: unknown
          referenced_tweets?: { type?: unknown; id?: unknown }[]
        }[]
      }

      return (body.data ?? []).flatMap((post) =>
        typeof post.id === 'string' && typeof post.text === 'string'
          ? [
              {
                id: post.id,
                text: post.text,
                ...(typeof post.author_id === 'string' ? { authorId: post.author_id } : {}),
                ...(typeof post.lang === 'string' ? { lang: post.lang } : {}),
                ...(typeof post.created_at === 'string' ? { createdAt: post.created_at } : {}),
                ...(() => {
                  const parent = post.referenced_tweets?.find((ref) => ref.type === 'replied_to')

                  return typeof parent?.id === 'string' ? { repliedTo: parent.id } : {}
                })(),
              },
            ]
          : [],
      )
    },

    async like(accessToken: string, botId: string, postId: string): Promise<void> {
      await call(`/2/users/${encodeURIComponent(botId)}/likes`, {
        method: 'POST',
        headers: bearer(accessToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ tweet_id: postId }),
      })
    },

    async reply(accessToken: string, text: string, inReplyTo: string): Promise<string> {
      const res = await call('/2/tweets', {
        method: 'POST',
        headers: bearer(accessToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ text, reply: { in_reply_to_tweet_id: inReplyTo } }),
      })
      const body = (await res.json()) as { data?: { id?: unknown } }

      return typeof body.data?.id === 'string' ? body.data.id : ''
    },

    async deletePost(accessToken: string, postId: string): Promise<void> {
      await call(`/2/tweets/${encodeURIComponent(postId)}`, {
        method: 'DELETE',
        headers: bearer(accessToken),
      })
    },
  }
}
