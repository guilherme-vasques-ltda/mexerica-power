// The Mexeriquinhas a Bot's face can be: a role of the catalog, or `base` for none.
// `mexeriquinhas.json` is a copy of packages/mexeriquinhas/src/catalog.json; change the
// source and run `node scripts/sync-mexeriquinhas.mjs`.
import catalog from './mexeriquinhas.json'

export type MexeriquinhaRole = {
  id: string
  name: string
  /** The role in English, which the model reads when it picks a face. */
  en: string
  pt: string
  category: string
  art: string
  aliases?: readonly string[]
}

/** The neutral Mexeriquinha, for a Bot with no role. */
export const MEXERIQUINHA_BASE = 'base'

export const AVATAR_FEATURES = { roleAvatars: true, visualOnlyAvatar: true } as const

const ROLES: readonly MexeriquinhaRole[] = catalog.roles
const BY_ID = new Map(ROLES.map((role) => [role.id, role]))

/** The ids of the 119 roles, in catalog order. */
export const MEXERIQUINHA_ROLE_IDS = ROLES.map((role) => role.id) as [string, ...string[]]

/** Every Mexeriquinha a Bot may store as its face: the roles, then `base`. */
export const MEXERIQUINHA_IDS = [...MEXERIQUINHA_ROLE_IDS, MEXERIQUINHA_BASE] as [
  string,
  ...string[],
]

/** The roles a Bot with no picked face gets, chosen by its id. Append only. */
export const MEXERIQUINHA_DEFAULTS: readonly string[] = catalog.defaults

/** Every role as `id (English role)`, for a tool's description of its avatar field. */
export const MEXERIQUINHA_CHOICES = ROLES.map((role) => `${role.id} (${role.en})`).join(', ')

/** The role a stored avatar names, if it is one. */
export function mexeriquinhaRole(id?: string | null): MexeriquinhaRole | undefined {
  return id ? BY_ID.get(id) : undefined
}

/** Whether `id` names a Mexeriquinha: one of the roles, or `base`. */
export function isMexeriquinha(id?: string | null): boolean {
  return id === MEXERIQUINHA_BASE || mexeriquinhaRole(id) !== undefined
}
