// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Mexeriquinhas a Bot's face can be: a role of the catalog, or `base` for none.
// `catalog.json` is a copy of packages/mexeriquinhas/src/catalog.json; change the source and
// run `node scripts/sync-mexeriquinhas.mjs`. The backend reads the same catalog
// (apps/backend/src/lib/agent/mexeriquinhas.ts).
import catalog from './catalog.json' with { type: 'json' }

export type MexeriquinhaFrame =
  | 'livre-1'
  | 'livre-2'
  | 'piscar'
  | 'trabalhando-1'
  | 'trabalhando-2'
  | 'precisa-resposta'
  | 'dormindo-1'
  | 'dormindo-2'
  | 'erro'

export type MexeriquinhaRole = {
  id: string
  /** A proper name: never translated. */
  name: string
  /** The role in English, which is also its translation key. */
  en: string
  pt: string
  category: string
  art: string
  aliases?: readonly string[]
}

/** The neutral Mexeriquinha, for a Bot with no role. */
export const MEXERIQUINHA_BASE = 'base'

export const MEXERIQUINHA_ROLES: readonly MexeriquinhaRole[] = catalog.roles

export const MEXERIQUINHA_CATEGORIES: readonly { id: string; en: string; pt: string }[] =
  catalog.categories

/** The roles a Bot with no picked face gets, chosen by its id. Append only, as on the backend. */
export const MEXERIQUINHA_DEFAULTS: readonly string[] = catalog.defaults

const BY_ID = new Map(MEXERIQUINHA_ROLES.map((role) => [role.id, role]))
const NOT_PROFESSIONAL = new Set<string>(catalog.notProfessional)
const SIZES = [...catalog.sizes].sort((a, b) => a - b)

/** The role a stored avatar names, if it is one. */
export function mexeriquinhaRole(picked?: string | null): MexeriquinhaRole | undefined {
  return picked ? BY_ID.get(picked) : undefined
}

/** A stored avatar that names a Mexeriquinha: a role of the catalog, or `base`. */
export function isMexeriquinha(picked?: string | null): boolean {
  return picked === MEXERIQUINHA_BASE || mexeriquinhaRole(picked) !== undefined
}

/**
 * How many of the defaults an id picks from: fixed, as the backend's `DERIVED_COUNT`
 * (apps/backend/src/lib/agent/bot-avatars.ts), so appending a default changes nobody's face.
 */
export const DERIVED_COUNT = 21

/**
 * The default role an id selects: FNV-1a over the first UTF-16 code unit of each code point
 * (what `for…of` with `charCodeAt(0)` walks), as `derivedBotAvatar` (lib/botAvatars.ts) hashes
 * and as the backend's `derivedAvatar` picks, so every client shows the face the server would
 * store. `defaults` is only for tests.
 */
export function derivedMexeriquinha(
  agentId: string,
  defaults: readonly string[] = MEXERIQUINHA_DEFAULTS,
): string {
  let hash = 2166136261

  for (const char of agentId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0

  return defaults[hash % DERIVED_COUNT]
}

/** The art set a Bot shows: its picked role's, `base`, or the one its id selects. */
export function mexeriquinhaArt(agentId: string, picked?: string | null): string {
  if (picked === MEXERIQUINHA_BASE) return MEXERIQUINHA_BASE

  return (mexeriquinhaRole(picked) ?? BY_ID.get(derivedMexeriquinha(agentId)))?.art ?? 'base'
}

/** The file for one frame, at the smallest size that stays sharp in a `box`-px square at 2x. */
export function mexeriquinhaUrl(art: string, frame: MexeriquinhaFrame, box: number): string {
  const size = SIZES.find((side) => side >= box * 2) ?? SIZES[SIZES.length - 1]

  return `/mexerica/mexeriquinhas/${art}/${String(size)}/${frame}.webp`
}

/** Care roles say they do not replace a professional. */
export function mexeriquinhaNeedsNotice(roleId: string): boolean {
  return NOT_PROFESSIONAL.has(roleId)
}
