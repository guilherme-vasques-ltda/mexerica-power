import { bool, boundedInt, optional } from './env'

/**
 * The @mexericabot answer on X when the Chrome extension saves a post (MEP-1071). On unless
 * MEXERICA_X_BOT=false; it stays quiet until the X app keys, the token key and the one-time
 * connection of the bot account are all in place.
 */
export function mexericaXBotConfig() {
  return {
    enabled: bool('MEXERICA_X_BOT', true),
    clientId: optional('X_OAUTH2_CLIENT_ID'),
    clientSecret: optional('X_OAUTH2_CLIENT_SECRET'),
    /** 32 bytes, hex or base64: seals the bot's OAuth tokens at rest. */
    tokenKey: optional('MEXERICA_X_BOT_TOKEN_KEY'),
    tokenKeyPrevious: optional('MEXERICA_X_BOT_TOKEN_KEY_PREVIOUS'),
    /** The only account the connection accepts. */
    username: (optional('MEXERICA_X_BOT_USERNAME') ?? 'mexericabot')
      .replace(/^@+/, '')
      .toLowerCase(),
    /** The bot's permanent X user id; when set, a sign-in as any other id is refused. */
    userId: optional('MEXERICA_X_BOT_USER_ID'),
    /** Defaults to <MEXERICA_PUBLIC_URL>/mexerica/x-bot/oauth/callback. */
    redirectUri: optional('MEXERICA_X_BOT_REDIRECT_URI'),
    /** The like next to the reply. Off: X removed likes from its self-serve plans; true turns it on. */
    like: bool('MEXERICA_X_BOT_LIKE', false),
    perUserPerHour: boundedInt('MEXERICA_X_BOT_USER_PER_HOUR', 10, { min: 1, max: 1000 }),
    perUserPerDay: boundedInt('MEXERICA_X_BOT_USER_PER_DAY', 30, { min: 1, max: 10_000 }),
    globalPerHour: boundedInt('MEXERICA_X_BOT_GLOBAL_PER_HOUR', 100, { min: 1, max: 100_000 }),
  }
}
