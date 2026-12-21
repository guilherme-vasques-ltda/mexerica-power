export type PersonalCapyOp =
  | { kind: 'capy-captains'; revision?: string; cursor?: string; pinned?: string[] }
  | { kind: 'capy-history'; revision: string; captain: string; after?: string }

export function personalCapyRequest(op: Record<string, unknown>): PersonalCapyOp {
  const match = (value: unknown, pattern: RegExp) => {
    if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid Capy operation')

    return value
  }
  const revision = () => match(op.revision, /^[a-f0-9]{64}$/u)
  const remoteId = (value: unknown) => match(value, /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u)

  switch (op.kind) {
    case 'capy-captains':
      if (op.pinned !== undefined && (!Array.isArray(op.pinned) || op.pinned.length > 10))
        throw new Error('Invalid Capy selection')

      return {
        kind: op.kind,
        ...(op.revision === undefined ? {} : { revision: revision() }),
        ...(op.cursor === undefined
          ? {}
          : { cursor: match(op.cursor, /^\d{1,15}:[A-Za-z0-9_-]{1,100}$/u) }),
        ...(Array.isArray(op.pinned) ? { pinned: op.pinned.map(remoteId) } : {}),
      }
    case 'capy-history':
      return {
        kind: op.kind,
        revision: revision(),
        captain: remoteId(op.captain),
        ...(op.after === undefined ? {} : { after: match(op.after, /^[\w-]{13,26}$/u) }),
      }
    default:
      throw new Error('Unknown Bot bridge operation')
  }
}
