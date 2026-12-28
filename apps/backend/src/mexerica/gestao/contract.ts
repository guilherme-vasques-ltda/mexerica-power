// What the management area's server and panel agree on (contract v1). The panel reads only what it
// knows: a missing capability turns its feature off, and an unknown one is ignored.

export const GESTAO_CONTRACT_VERSION = 'v1'

/**
 * Every capability v1 knows. All of them only read, except `stock.write`, which changes the cloud
 * machine stock. Acting on an account is not part of v1.
 */
export const GESTAO_CAPABILITIES = [
  'self.read',
  'overview.read',
  'accounts.search',
  'accounts.read',
  'teams.read',
  'usage.read',
  'sessions.read',
  'audit.read',
  'connectors.read',
  'stock.read',
  'stock.write',
] as const

const MODERATION_CAPABILITIES = ['moderation.read', 'moderation.decide'] as const
const PUBLICATION_CAPABILITIES = ['publication_review.read', 'publication_review.decide'] as const

export type GestaoCapability =
  | (typeof GESTAO_CAPABILITIES)[number]
  | (typeof MODERATION_CAPABILITIES)[number]
  | (typeof PUBLICATION_CAPABILITIES)[number]

export const restrictedCapabilities = (review: boolean): GestaoCapability[] => [
  'self.read',
  ...MODERATION_CAPABILITIES,
  ...(review ? PUBLICATION_CAPABILITIES : []),
]

export const GESTAO_ROLES = ['owner', 'viewer'] as const

export type GestaoRole = (typeof GESTAO_ROLES)[number]

const ROLE_CAPABILITIES: Record<GestaoRole, readonly GestaoCapability[]> = {
  owner: GESTAO_CAPABILITIES,
  // Masked lookups only: no access record of other operators, no connector report, no stock.
  viewer: [
    'self.read',
    'overview.read',
    'accounts.search',
    'accounts.read',
    'teams.read',
    'usage.read',
  ],
}

export const isGestaoRole = (value: unknown): value is GestaoRole =>
  typeof value === 'string' && (GESTAO_ROLES as readonly string[]).includes(value)

/** A role the server does not know grants nothing. */
export const capabilitiesFor = (role: unknown): GestaoCapability[] =>
  isGestaoRole(role) ? [...ROLE_CAPABILITIES[role]] : []

/** `GET /v1/me`: who is asking and what the panel may offer them. */
export type GestaoMe = {
  contract: typeof GESTAO_CONTRACT_VERSION
  operator: { id: string; role: GestaoRole }
  capabilities: GestaoCapability[]
}

export const gestaoMe = (operator: { id: string; role: GestaoRole }): GestaoMe => ({
  contract: GESTAO_CONTRACT_VERSION,
  operator: { id: operator.id, role: operator.role },
  capabilities: capabilitiesFor(operator.role),
})

/**
 * How a v1 panel reads `/v1/me`, from this server or one a version apart: anything it cannot
 * read offers nothing, and fields or capabilities it does not know are dropped.
 */
export function readGestaoMe(body: unknown): { capabilities: GestaoCapability[] } {
  const raw = (body as { capabilities?: unknown } | null)?.capabilities

  if ((body as { contract?: unknown } | null)?.contract !== GESTAO_CONTRACT_VERSION)
    return { capabilities: [] }
  if (!Array.isArray(raw)) return { capabilities: [] }

  return {
    capabilities: raw.filter((item): item is GestaoCapability =>
      (
        [
          ...GESTAO_CAPABILITIES,
          ...MODERATION_CAPABILITIES,
          ...PUBLICATION_CAPABILITIES,
        ] as readonly unknown[]
      ).includes(item),
    ),
  }
}
