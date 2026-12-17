// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import catalog from '../../../../packages/mexeriquinhas/src/catalog.json'

type CatalogRole = {
  id: string
  art: string
  aliases?: readonly string[]
}

const ROLES = catalog.roles as readonly CatalogRole[]
const DEFAULTS = catalog.defaults as readonly string[]
const DERIVED_COUNT = 21

const ROLE_BY_ID = new Map<string, string>()

for (const role of ROLES) {
  ROLE_BY_ID.set(role.id, role.art)
  for (const alias of role.aliases ?? []) {
    if (!ROLE_BY_ID.has(alias)) ROLE_BY_ID.set(alias, role.art)
  }
}

export const AVATAR_TINT_HEX: Record<string, string> = {
  sand: '#F2E7D3',
  peach: '#F8DCCB',
  rose: '#F6D5DE',
  lilac: '#E5DCF5',
  sky: '#D6E6F7',
  mint: '#D3EEDF',
  sage: '#E1E9D1',
  slate: '#E1E4EA',
}

/** Deterministic FNV-1a role derivation matching Desktop and Backend (`derivedMexeriquinha`). */
export function derivedMexeriquinhaRole(agentId: string): string {
  let hash = 2166136261

  for (const ch of agentId) {
    hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0
  }

  return DEFAULTS[hash % DERIVED_COUNT] ?? 'base'
}

function isUploadedAvatarUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false
  try {
    const parsed = new URL(raw)

    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

/** Resolves the Mexeriquinha art key (`berga`, `developer`, `base`, etc.) for a Bot. */
export function resolveMexeriquinhaArt(args: {
  sessionId: string
  avatar?: string | null
  berga?: boolean
}): string {
  if (args.berga) return 'berga'
  if (args.avatar === 'base') return 'base'
  if (args.avatar) {
    const byRole = ROLE_BY_ID.get(args.avatar)

    if (byRole) return byRole
    if ((catalog.arts as readonly string[]).includes(args.avatar)) return args.avatar
  }
  const derivedRole = derivedMexeriquinhaRole(args.sessionId)

  return ROLE_BY_ID.get(derivedRole) ?? 'base'
}

export function resolveBotAvatarSrc(args: {
  sessionId: string
  avatar?: string | null
  berga?: boolean
}): { src: string; uploaded: boolean } {
  if (!args.berga && isUploadedAvatarUrl(args.avatar)) {
    return { src: args.avatar, uploaded: true }
  }
  const art = resolveMexeriquinhaArt(args)

  return { src: `brand/mexeriquinhas/${art}.webp`, uploaded: false }
}

/** Creates a crisp Bot or Berga avatar badge matching Mexerica Desktop's tint disc + Mexeriquinha face. */
export function createBotAvatarElement(args: {
  sessionId: string
  avatar?: string | null
  avatarBackground?: string | null
  berga?: boolean
  size?: number
  className?: string
}): HTMLSpanElement {
  const size = args.size ?? 24
  const wrap = document.createElement('span')

  wrap.className = `mx-bot-avatar${args.className ? ` ${args.className}` : ''}`
  wrap.style.width = `${size}px`
  wrap.style.height = `${size}px`
  wrap.setAttribute('aria-hidden', 'true')

  const { src, uploaded } = resolveBotAvatarSrc(args)

  if (uploaded) {
    const img = document.createElement('img')

    img.className = 'mx-bot-avatar-photo'
    img.src = src
    img.alt = ''
    img.draggable = false
    wrap.appendChild(img)

    return wrap
  }

  const tintHex = args.avatarBackground ? AVATAR_TINT_HEX[args.avatarBackground] : undefined

  if (tintHex) {
    const disc = document.createElement('span')

    disc.className = 'mx-bot-avatar-disc'
    disc.style.backgroundColor = tintHex
    wrap.appendChild(disc)
  }

  const img = document.createElement('img')

  img.className = 'mx-bot-avatar-face'
  img.src = src
  img.alt = ''
  img.draggable = false
  wrap.appendChild(img)

  return wrap
}
