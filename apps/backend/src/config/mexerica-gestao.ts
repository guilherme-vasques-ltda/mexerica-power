import { bool, boundedInt, optional } from './env'

/** What the private entry needs to answer anything; null until every value is set and valid. */
export type GestaoEntrySettings = {
  /** The panel's own address, exactly as the browser sends it in Origin, e.g. https://gestao.example.com. */
  origin: string
  /** Keys the panel's Worker signs every request with: the current one, then the previous one while it rotates. */
  channelKeys: Buffer[]
  /** Key of the HMAC that records a search term, kept apart so it outlives a channel key rotation. */
  termKey?: Buffer
}

const HEX_KEY = /^(?:[0-9a-f]{2}){32,}$/i

const origin = (value: string | undefined) => {
  if (!value) return null
  try {
    const url = new URL(value)

    return url.protocol === 'https:' && url.origin === value ? value : null
  } catch {
    return null
  }
}

const key = (value: string | undefined) =>
  value && HEX_KEY.test(value) ? Buffer.from(value, 'hex') : null

/**
 * The management area for the server's own operators (MEP-557): people sign in with their
 * Mexerica account and a passkey, and the panel's Worker reaches the private entry over a signed
 * channel. Off unless set, self-hosted servers included; on, it refuses every request until the
 * origin and the channel key are set and valid.
 */
export function mexericaGestaoConfig() {
  const panel = origin(optional('MEXERICA_GESTAO_ORIGIN'))
  const current = key(optional('MEXERICA_GESTAO_CHANNEL_SECRET'))
  const previous = key(optional('MEXERICA_GESTAO_CHANNEL_SECRET_PREVIOUS'))
  const rawTermKey = optional('MEXERICA_GESTAO_AUDIT_TERM_KEY')
  const termKey = key(rawTermKey)
  const entry: GestaoEntrySettings | null =
    // A term key that is set but malformed closes the entry, rather than quietly using another key.
    panel && current && (!rawTermKey || termKey)
      ? {
          origin: panel,
          channelKeys: previous ? [current, previous] : [current],
          ...(termKey ? { termKey } : {}),
        }
      : null

  return {
    enabled: bool('MEXERICA_GESTAO_ENABLED', false),
    peopleEnabled: bool('MEXERICA_GESTAO_PEOPLE_ENABLED', false),
    pagesEnabled: bool('MEXERICA_GESTAO_PAGES_ENABLED', false),
    /** The private entry's own port; only the tunnel reaches it, never the public API's port. */
    port: boundedInt('MEXERICA_GESTAO_PORT', 3010, { min: 0, max: 65_535 }),
    /**
     * The address the entry listens on: a name on a network only the tunnel shares with the backend.
     * Unset, the entry does not open at all, rather than on every interface.
     */
    listenHost: optional('MEXERICA_GESTAO_LISTEN_HOST'),
    entry,
  }
}
