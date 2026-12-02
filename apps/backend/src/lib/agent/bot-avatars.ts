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

/** Every face name a Bot may store: the upstream ones, then each Mexeriquinha role and `base`. */
export const ALL_BOT_AVATARS = [...BOT_AVATARS, ...MEXERIQUINHA_IDS] as [string, ...string[]]

const KNOWN = new Set<string>(ALL_BOT_AVATARS)

/** Whether `name` is a face from either catalog (an uploaded photo is not one). */
export function isBotAvatar(name?: string | null): name is string {
  return name != null && KNOWN.has(name)
}

// The tints a Bot's character may sit on, by name; clients own the colors.
// `none` (or no value) puts the character on a white disc; clients own the colors.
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

/** Only the first 21 defaults are derived from an id, so appending one changes no one's. */
const DERIVED_COUNT = 21

/** The face clients show for a conversation with no `avatar` (FNV-1a of the id). */
export function derivedAvatar(sessionId: string): string {
  let hash = 2166136261

  for (const char of sessionId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0

  return MEXERIQUINHA_DEFAULTS[hash % DERIVED_COUNT] ?? MEXERIQUINHA_BASE
}
