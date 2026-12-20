// What the app and the server agree on for the delegation guide (MEP-1304). Main checks every
// write with it before it leaves for the server, and the renderer parses every answer with it.
export const GUIDE_MAX = 2000

export type GuideScope = 'team' | 'personal'

type GuideHttpRequest = { method: 'GET' | 'PUT' | 'DELETE'; path: string; body?: unknown }

export type DelegationGuideOperation =
  | { kind: 'delegationGuide' }
  | { kind: 'setDelegationGuide'; scope: GuideScope; text: string | null }

export type SavedGuide = { text: string; updatedAt: string }

export type DelegationGuideView = {
  team: SavedGuide | null
  personal: SavedGuide | null
  canEditTeam: boolean
  maxLength: number
}

const SCOPES: readonly GuideScope[] = ['team', 'personal']

/** The text as the server keeps it, or null when it would be refused. */
export function cleanGuide(text: string): string | null {
  const clean = text.replace(/\r\n?/gu, '\n').trim()

  return clean && clean.length <= GUIDE_MAX ? clean : null
}

/** Main's only route for a guide operation; anything outside the contract throws. */
export function delegationGuideRequest(
  base: string,
  op: DelegationGuideOperation,
): GuideHttpRequest {
  if (op.kind === 'delegationGuide') return { method: 'GET', path: `${base}/delegation-guide` }
  const scope = SCOPES.find((value) => value === op.scope)

  if (!scope) throw new Error('Invalid guide')
  const path = `${base}/delegation-guide/${scope}`

  if (op.text === null) return { method: 'DELETE', path }
  const text = typeof op.text === 'string' ? cleanGuide(op.text) : null

  if (text === null) throw new Error('Invalid guide')

  return { method: 'PUT', path, body: { text } }
}

function saved(raw: unknown): SavedGuide | null {
  if (!raw || typeof raw !== 'object') return null
  const { text, updatedAt } = raw as Record<string, unknown>

  return typeof text === 'string' && typeof updatedAt === 'string' ? { text, updatedAt } : null
}

export function parseDelegationGuide(raw: unknown): DelegationGuideView {
  const value = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const max = value.maxLength

  return {
    team: saved(value.team),
    personal: saved(value.personal),
    canEditTeam: value.canEditTeam === true,
    maxLength:
      typeof max === 'number' && Number.isInteger(max) && max > 0 && max <= GUIDE_MAX
        ? max
        : GUIDE_MAX,
  }
}
