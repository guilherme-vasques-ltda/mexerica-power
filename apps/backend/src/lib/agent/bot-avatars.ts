// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MEXERIQUINHA_BASE, MEXERIQUINHA_DEFAULTS, MEXERIQUINHA_IDS } from './mexeriquinhas'

// The upstream faces, by name (the file in each client without `.svg`). Bots that
// already have one keep it, so the list stays as it is: same order, append only.
// The faces now offered are the Mexeriquinhas, from packages/mexeriquinhas/src/catalog.json.
export const BOT_AVATARS = [
  '01-vermeer-girl',
  '02-leonardo',
  '03-mona-lisa',
  '04-venus',
  '05-rembrandt',
  '06-beethoven',
  '07-ada',
  '08-socrates',
  '09-frida',
  '10-van-gogh',
  '11-mozart',
  '12-newton',
  '13-shakespeare',
  '14-napoleon',
  '15-cleopatra',
  '16-athena',
  '17-the-scream',
  '18-american-gothic',
  '19-the-fifer',
  '20-son-of-man',
  '21-the-milkmaid',
  '22-lady-with-an-ermine',
  '23-girl-with-peaches',
  '24-the-blue-boy',
  '25-infanta',
  '26-the-swing',
  '27-the-astronomer',
  '28-the-sleeping-gypsy',
  '29-amelia-earhart',
] as const

/**
 * A face name a Bot may store: one of BOT_AVATARS or a Mexeriquinha (see isBotAvatar).
 * Kept as a name for the places that held the upstream union; the catalog is too large
 * for a useful literal union, so it is a string checked at the edges.
 */
// eslint-disable-next-line sonarjs/redundant-type-aliases -- names what the string holds, as upstream's type did
export type BotAvatar = string

/** Every face name a Bot may store: the upstream ones, then each Mexeriquinha role and `base`. */
export const ALL_BOT_AVATARS = [...BOT_AVATARS, ...MEXERIQUINHA_IDS] as [BotAvatar, ...BotAvatar[]]

const KNOWN = new Set<string>(ALL_BOT_AVATARS)

/**
 * Whether `name` is a face from either catalog (an uploaded photo is not one). The one
 * check both avatar routes use: POST takes exactly these (its enum is ALL_BOT_AVATARS),
 * PATCH these or a legacy upstream-shaped name.
 */
export function isBotAvatar(name?: string | null): name is BotAvatar {
  return name != null && KNOWN.has(name)
}

// The tints a Bot's character may sit on, by name; clients own the colors.
// `none` (or no value) puts no disc behind the character.
export const BOT_AVATAR_BACKGROUNDS = [
  'none',
  'sand',
  'peach',
  'rose',
  'lilac',
  'sky',
  'mint',
  'sage',
  'slate',
] as const

export type BotAvatarBackground = (typeof BOT_AVATAR_BACKGROUNDS)[number]

/**
 * Only the first 21 defaults are derived from an id, so appending one changes no one's. The
 * Desktop keeps the same count (apps/desktop/src/mexerica/mexeriquinhas.ts `DERIVED_COUNT`).
 */
const DERIVED_COUNT = 21

/**
 * FNV-1a of the id, over the first UTF-16 code unit of each code point (what `for…of` with
 * `charCodeAt(0)` walks), as the clients hash it.
 */
function idHash(sessionId: string): number {
  let hash = 2166136261

  for (const char of sessionId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0

  return hash
}

/** The face clients show for a conversation with no `avatar` (FNV-1a of the id). */
export function derivedAvatar(sessionId: string): BotAvatar {
  return MEXERIQUINHA_DEFAULTS[idHash(sessionId) % DERIVED_COUNT] ?? MEXERIQUINHA_BASE
}

/** As upstream: only the first 28 upstream faces are derived from an id. */
const UPSTREAM_DERIVED_COUNT = 28

/**
 * The upstream face upstream's `derivedAvatar` picked for this id. It exists for clients
 * that only draw the upstream characters (the iOS and Android apps, in a push): they get
 * the face they would derive themselves for a Bot whose face is a Mexeriquinha.
 */
export function derivedUpstreamAvatar(sessionId: string): (typeof BOT_AVATARS)[number] {
  return BOT_AVATARS[idHash(sessionId) % UPSTREAM_DERIVED_COUNT] ?? BOT_AVATARS[0]
}
