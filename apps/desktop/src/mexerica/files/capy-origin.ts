export type CapyOrigin = { captainId: string; captainName: string; version?: string }

/** The origin of a file saved from a Captain; an older server sends none. */
export function parseCapyOrigin(raw: unknown): { capy?: CapyOrigin } {
  const { captainId, captainName, version } = (raw ?? {}) as Record<string, unknown>

  if (typeof captainId !== 'string' || typeof captainName !== 'string') return {}

  return { capy: { captainId, captainName, ...(typeof version === 'string' && { version }) } }
}
