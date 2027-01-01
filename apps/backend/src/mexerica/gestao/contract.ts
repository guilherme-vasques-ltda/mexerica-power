// What the management area's server and panel agree on (contract v1). The panel reads only what it
// knows: a missing capability turns its feature off, and an unknown one is ignored.

export const GESTAO_CONTRACT_VERSION = 'v1'

export const TICKET_CAPABILITIES = ['tickets.read', 'tickets.write'] as const
export const PAGES_READ = 'pages.read'
export const BILLING_READ = 'billing.read' as const
export const BILLING_ACT = 'billing.act' as const

/** The ordinary management capabilities v1 knows. */
export const GESTAO_CAPABILITIES = [
  'self.read',
  'overview.read',
  'accounts.search',
  'accounts.read',
  'teams.read',
  'usage.read',
  'sessions.read',
  'audit.read',
  'people.read',
  'people.act',
  'connectors.read',
  'stock.read',
  'stock.write',
  ...TICKET_CAPABILITIES,
] as const

const MODERATION_CAPABILITIES = ['moderation.read', 'moderation.decide'] as const
const PUBLICATION_CAPABILITIES = ['publication_review.read', 'publication_review.decide'] as const

export type GestaoCapability =
  | (typeof GESTAO_CAPABILITIES)[number]
  | (typeof MODERATION_CAPABILITIES)[number]
  | (typeof PUBLICATION_CAPABILITIES)[number]
  | typeof BILLING_READ
  | typeof BILLING_ACT
  | typeof PAGES_READ

export const restrictedCapabilities = (review: boolean, people = false): GestaoCapability[] => [
  'self.read',
  ...MODERATION_CAPABILITIES,
  ...(review ? PUBLICATION_CAPABILITIES : []),
  ...(people ? PEOPLE_PACKAGE_CAPABILITIES : []),
  ...STOCK_PACKAGE_CAPABILITIES,
]

export const PEOPLE_PACKAGE_CAPABILITIES = [
  'overview.read',
  'accounts.search',
  'people.read',
  'people.act',
] as const

export const STOCK_PACKAGE_CAPABILITIES = ['stock.read', 'stock.write'] as const

export const isStockCapability = (capability: GestaoCapability) =>
  STOCK_PACKAGE_CAPABILITIES.some((stock) => stock === capability)

export const isBillingCapability = (capability: GestaoCapability) =>
  capability === BILLING_READ || capability === BILLING_ACT

export const isPeopleCapability = (capability: GestaoCapability) =>
  capability === 'people.read' || capability === 'people.act'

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
          BILLING_READ,
          BILLING_ACT,
          PAGES_READ,
        ] as readonly unknown[]
      ).includes(item),
    ),
  }
}
