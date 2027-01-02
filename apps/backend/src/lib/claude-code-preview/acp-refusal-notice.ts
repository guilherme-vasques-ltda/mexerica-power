// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// How an agent's refusal reads: its adapter error, its notice, and whether it is out of usage.
// No imports, so logging can classify a refusal without importing the backend's errors.

/** The adapter's own JSON-RPC error, relayed by the gateway in `error.data` under -32603. */
export type AcpAdapterError = { code: number; message: string }

export class OpenAbRpcError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly adapter?: AcpAdapterError,
    /**
     * The gateway's `error.data.kind`, which tells apart refusals that share a code. Runtimes up to
     * v0.1.123 send none: delete the text matches that back it up once they are unsupported.
     */
    readonly kind?: string,
    /** Mexerica (MEP-2978): `error.data.reason`, why a runtime that took nothing refused. */
    readonly reason?: string,
  ) {
    super(message)
    this.name = 'OpenAbRpcError'
  }
}

/**
 * ACP assigns -32000 to `auth_required`: the agent holds no provider credential it
 * can bill, so a sign-in unblocks the turn and a retry never does. There is no
 * cheaper pre-flight — the agent CLI re-reads its own credential store, so a
 * session that was signed in a minute ago can raise this on the next turn.
 */
const ACP_AUTH_REQUIRED_CODE = -32000
/**
 * The prefix `RequestError.authRequired()` always carries, with or without an
 * adapter's own suffix. The code alone does not prove auth: JSON-RPC reserves
 * -32000..-32099 for implementation-defined server errors, and openab already
 * spends neighbours in that range on other conditions (-32003 key rejected,
 * -32004 dormant, -32005 busy). Requiring both fails closed — an adapter that
 * reuses -32000 for something else keeps its diagnostics instead of being
 * mislabelled as a sign-out.
 */
const ACP_AUTH_REQUIRED_MESSAGE = 'Authentication required'

/** Product code every client keys on to render sign-in guidance. */
export const RUNTIME_AUTH_REQUIRED_CODE = 'runtime_auth_required'
export const RUNTIME_AUTH_REQUIRED_MESSAGE =
  'This agent’s sign-in is no longer valid, so it could not start the turn. Sign it in again, ask its owner to, or switch to another runtime, then resend your message.'

// Runtimes before v0.1.50 send the adapter's error only in openab-core's display wrapper,
// `**<Label>** (code: N)\n<message>`. Delete this fallback once they are unsupported.
const ACP_WRAPPED = /^\*\*[^*\n]+\*\* \(code: (-?\d+)\)\n([\s\S]*)/u

/** The adapter's own error behind the gateway's -32603, from runtime v0.1.50 on its `data`. */
function adapterError(error: OpenAbRpcError): AcpAdapterError | undefined {
  if (error.code !== -32603) return undefined
  if (error.adapter) return error.adapter
  const wrapped = ACP_WRAPPED.exec(error.message)

  return wrapped ? { code: Number(wrapped[1]), message: wrapped[2] ?? '' } : undefined
}

export function acpErrorCode(error: OpenAbRpcError): number | undefined {
  return adapterError(error)?.code ?? error.code
}

/**
 * The provider answered HTTP 402: no usage left (Grok Build: `usage balance exhausted`). Only
 * credits or a reset fix it, so it is a product state, not a transport failure.
 */
const PROVIDER_PAYMENT_REQUIRED = /\(status 402 Payment Required\): ?([^\n]*)/u

/** Claude: -32603 `Internal error: <notice>`. Codex: bare `Internal error`, notice on a `> ` line. */
const CLAUDE_NOTICE = /^Internal error: (?:.* automatic compaction failed: )?([^\n]*)/u
const DETAIL_NOTICE = /(?:^|\n)Internal error\n> (?:Error running remote compact task: )?([^\n]*)/u
/**
 * The SDK's `USAGE_LIMIT_ERROR_PREFIXES`, Claude Code's `<model> requires usage credits.`, Codex's
 * (curly apostrophe), Anthropic's hold, OpenCode's free tier (1.x as the runtime relays it, 2.x
 * in its own error), and a spent OpenRouter key (`Key limit exceeded (total limit)`).
 */
const CLAUDE_USAGE_LIMIT =
  /^(?:You['’]ve hit your|You['’]ve reached your|You['’]re out of usage credits|[^\n]+? requires usage credits\.|Your org is out of usage|(?:API Error: )?Your account can['’]t receive replies from Claude|(?:The model provider refused the request: )?(?:Free usage limit reached|Key limit exceeded|Prompt tokens limit exceeded)\b)/u
/**
 * A credential the CLI can no longer use: Claude's `Failed to authenticate: …`, Codex's refusals and
 * 401s, a provider key disabled or revoked (403), and DeepSeek Harness with no key for the provider
 * route it was set to use (`turn failed: llm-deepseek: no API key for provider route "…"`).
 */
const CLAUDE_AUTH_FAILED =
  /^(?:Failed to authenticate\b|Invalid API key\b|unexpected status 401 Unauthorized\b|.*Please run \/login\b|workspace routing discovery unauthorized\b|Your access token could not be refreshed\b|(?:The model provider refused the request: )?403 Forbidden, Authorization failed\b|(?:turn failed: )?(?:[\w-]+: )?no API key for provider route\b)/u
const BALANCE_EXHAUSTED =
  /^(?:turn failed: )?Insufficient Balance(?: \(request_id: [^)\n]+\))?\.?$/u
/** Credits run out: Codex's workspace, an API account out of quota or credit, OpenCode and OpenRouter. */
const CREDITS_EXHAUSTED =
  /^(?:Your workspace is out of credits|Quota exceeded\. Check your plan and billing details|You exceeded your current quota|Credit balance is too low|(?:The model provider refused the request: )?(?:Free usage exceeded|This request requires more credits))\b/u
/**
 * Claude Code signed in with a Claude subscription it can no longer use (plan ended, payment past
 * due). Adapters that send it also add `errorKind` on a `> ` line, read first; the wording is the
 * fallback.
 */
const CLAUDE_SUBSCRIPTION_INACTIVE = /^Claude Code can['’]t use your Claude subscription\b/u
const SUBSCRIPTION_INACTIVE_KIND = /(?:^|\n)> \{[^\n]*"errorKind":"oauth_org_not_allowed"/u
const isAuthNotice = (n: string) =>
  CLAUDE_AUTH_FAILED.test(n) || CLAUDE_SUBSCRIPTION_INACTIVE.test(n)

/**
 * No wait ends these: Anthropic holds the account until its holder verifies it, and an OpenRouter
 * key past its total limit has no reset, unlike a daily, weekly or monthly one.
 */
const NEVER_RESETS =
  /^(?:(?:API Error: )?Your account can['’]t receive replies from Claude\b|(?:The model provider refused the request: )?(?:Key limit exceeded \(total limit\)|Prompt tokens limit exceeded\b.*\badjust the key['’]s total limit\b))/u

const isBalanceExhaustedNotice = (notice: string) =>
  BALANCE_EXHAUSTED.test(notice) || CREDITS_EXHAUSTED.test(notice)

/** Whether a spent allowance comes back by itself, so waiting for it helps. */
export const usageNoticeResets = (notice: string) =>
  !NEVER_RESETS.test(notice) && !isBalanceExhaustedNotice(notice)
/** An API account's own spend limit: an Anthropic key's, or a Codex key's, project's or organization's. */
const SPEND_LIMIT =
  /^(?:(?:API Error: 400 )?You have reached your specified (?:[\w-]+ )?API usage limits|Your API (?:key|project|organization) has reached its spend limit)\b/u
/** A provider's daily allowance, and that of the Mexerica AI. A limit per minute only throttles. */
const DAILY_LIMIT =
  /^(?:Rate limit reached for [^\n]*\bper day\b|You have used today['’]s IA do Mexerica allowance\b)/u
const isUsageLimitNotice = (n: string) =>
  CLAUDE_USAGE_LIMIT.test(n) || SPEND_LIMIT.test(n) || DAILY_LIMIT.test(n)
const isProductStateNotice = (n: string) =>
  isUsageLimitNotice(n) || isAuthNotice(n) || isBalanceExhaustedNotice(n)

/**
 * Provider workspace and key management links embedded in upstream error text (such as
 * OpenRouter's `/workspaces/...` or `/settings/keys/...` URLs) are trimmed to the provider origin
 * so end users are not shown unactionable dashboard paths.
 */
const PROVIDER_MANAGEMENT_URL =
  /https?:\/\/(?:www\.)?openrouter\.ai\/(?:workspaces|keys|settings\/keys)(?:\/[^\s"'<>()`*\]]*)?(?![\w-])/giu
const TRAILING_PUNCTUATION = new Set(['.', ',', ';', ':', '!', '?'])

export function sanitizeUpstreamErrorText(text: string): string {
  return text.replace(PROVIDER_MANAGEMENT_URL, (url) => {
    let end = url.length

    while (end > 0 && TRAILING_PUNCTUATION.has(url.charAt(end - 1))) end -= 1

    return `https://openrouter.ai${url.slice(end)}`
  })
}

/** Pi and OpenCode relay a provider's 429 as its JSON: its `message` is the notice. */
const PROVIDER_429 = /^The model provider refused the request: 429: (\{.*\})$/u

function providerSentence(notice: string): string {
  const body = PROVIDER_429.exec(notice)?.[1]

  if (!body) return notice
  try {
    const { message } = JSON.parse(body) as { message?: unknown }

    return typeof message === 'string' && isProductStateNotice(message) ? message : notice
  } catch {
    return notice
  }
}

/** The agent's own reason: after `Internal error: `, or a usage/sign-in notice on a `> ` line. */
export function claudeNotice(error: unknown): string | undefined {
  const adapter = error instanceof OpenAbRpcError ? adapterError(error) : undefined

  if (adapter?.code !== -32603) return undefined
  const notice = providerSentence(CLAUDE_NOTICE.exec(adapter.message)?.[1]?.trim() ?? '')
  const detail = DETAIL_NOTICE.exec((error as OpenAbRpcError).message)?.[1]?.trim()

  return notice || (detail && isProductStateNotice(detail) ? detail : undefined)
}

/**
 * The provider's own words behind an adapter's refusal: codex-acp ends some refused turns with
 * `end_turn`, which CodexTurnFailedError carries, with a lead of its own when compacting; every
 * other refusal is the notice after `Internal error: `.
 */
export const providerNotice = (error: unknown): string | undefined =>
  error instanceof Error && error.name === 'CodexTurnFailedError'
    ? error.message.replace(/^Error running remote compact task: /u, '')
    : claudeNotice(error)

/** Claude Code's notice when it names a usage limit or a sign-in failure, or undefined. */
export function claudeProductStateNotice(error: unknown): string | undefined {
  const notice = claudeNotice(error)

  return notice && isProductStateNotice(notice) ? notice : undefined
}

/** Claude Code can no longer use its Claude subscription: `errorKind`, else the notice's words. */
export function subscriptionInactive(error: OpenAbRpcError): boolean {
  const messages = [adapterError(error)?.message, error.message]

  return (
    CLAUDE_SUBSCRIPTION_INACTIVE.test(claudeNotice(error) ?? '') ||
    messages.some((message) => message && SUBSCRIPTION_INACTIVE_KIND.test(message))
  )
}

export function isRuntimeAuthRequired(error: unknown): boolean {
  if (!(error instanceof OpenAbRpcError)) return false
  if (isAuthNotice(claudeNotice(error) ?? '') || subscriptionInactive(error)) return true

  const { code, message } = adapterError(error) ?? error

  return code === ACP_AUTH_REQUIRED_CODE && message.includes(ACP_AUTH_REQUIRED_MESSAGE)
}

export const RUNTIME_USAGE_EXHAUSTED_CODE = 'runtime_usage_exhausted'

function usageExhaustedNotice(reason?: string, resets = true): string {
  const detail = reason ? ` (${reason})` : ''

  const remedy = resets ? 'Add credits or wait for its allowance to reset' : 'Add credits'

  return `This agent’s provider account has no usage left${detail}. ${remedy}, or switch to another agent, then resend your message.`
}

/** The sentence a client shows for a provider that refuses to bill, or undefined. */
export function runtimeUsageExhaustedMessage(error: unknown): string | undefined {
  const notice = providerNotice(error)

  if (notice && BALANCE_EXHAUSTED.test(notice)) return 'Insufficient Balance'
  if (notice) {
    const credits = CREDITS_EXHAUSTED.exec(notice)

    if (credits) return credits[0]
    if (isUsageLimitNotice(notice)) {
      if (sanitizeUpstreamErrorText(notice) !== notice)
        return usageExhaustedNotice(undefined, usageNoticeResets(notice))

      return notice
    }
  }
  // A caller may wrap the gateway's refusal, so its causes are read too.
  let match: RegExpExecArray | null = null
  let cause = error

  while (!match && cause instanceof Error) {
    match = PROVIDER_PAYMENT_REQUIRED.exec(cause.message)
    cause = cause.cause
  }
  if (!match) return undefined
  // The gateway appends its request id, which means nothing to the user.
  const reason = sanitizeUpstreamErrorText(match[1]?.split(' requestId=')[0]?.trim() ?? '')

  return usageExhaustedNotice(reason)
}

/**
 * The provider throttled or could not serve the request: HTTP 429, a rate limit, or an overload
 * (Anthropic's `overloaded_error`, 529). It clears on its own, so it is not a fault of ours. Only
 * errors from outside the backend count. Agent turn sites apply it; `logError` does not, so
 * other integrations' throttles keep their severity.
 */
const PROVIDER_THROTTLED = [
  /\b(?:status|HTTP|API Error:?)\s*(?:429|529)\b/iu,
  /\b429 Too Many Requests\b/iu,
  /\brate[_ -]?limit(?:ed|_error| exceeded| reached)?\b/iu,
  /\boverloaded_error\b/iu,
]

export function isUpstreamRateLimit(error: unknown): boolean {
  let cause: unknown = error

  while (cause instanceof Error) {
    const { message } = cause

    // The backend's own errors and other SDKs' (Slack, Mongo, Node) carry a string `code`; the
    // runtime's JSON-RPC error has a numeric one. Only the latter relays the model provider.
    if ('code' in cause && typeof cause.code === 'string') return false
    if (PROVIDER_THROTTLED.some((pattern) => pattern.test(message))) return true
    cause = cause.cause
  }

  return false
}
