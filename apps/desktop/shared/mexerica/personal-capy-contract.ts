export type CapyTarget = { revision: string; captain: string; projectId: string | null }

export type PersonalCapyOp =
  | { kind: 'capy-captains'; revision?: string; cursor?: string; pinned?: string[] }
  | (CapyTarget & { kind: 'capy-history'; after?: string; before?: string })
  | (CapyTarget & { kind: 'capy-crew' })
  | (CapyTarget & { kind: 'capy-subagents'; thread: string; after?: string })
  | (CapyTarget & { kind: 'capy-send'; text: string; clientKey: string })

export function personalCapyRequest(op: Record<string, unknown>): PersonalCapyOp {
  const match = (value: unknown, pattern: RegExp) => {
    if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid Capy operation')

    return value
  }
  const revision = () => match(op.revision, /^[a-f0-9]{64}$/u)
  const remoteId = (value: unknown) => match(value, /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u)
  const target = () => ({
    revision: revision(),
    captain: remoteId(op.captain),
    projectId: op.projectId === null ? null : remoteId(op.projectId),
  })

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
      if (op.before !== undefined && op.after !== undefined) throw new Error('Invalid page')

      return {
        kind: op.kind,
        ...target(),
        ...(op.after === undefined ? {} : { after: match(op.after, /^[\w-]{13,26}$/u) }),
        ...(op.before === undefined ? {} : { before: match(op.before, /^[\w-]{13,26}$/u) }),
      }
    case 'capy-crew':
      return { kind: op.kind, ...target() }
    case 'capy-subagents':
      return {
        kind: op.kind,
        ...target(),
        thread: remoteId(op.thread),
        ...(op.after === undefined ? {} : { after: match(op.after, /^[ -~]{1,200}$/u) }),
      }
    case 'capy-send': {
      const text = typeof op.text === 'string' ? op.text.trim() : ''

      if (!text || text.length > 4000) throw new Error('Invalid Capy message')

      return {
        kind: op.kind,
        ...target(),
        text,
        clientKey: match(op.clientKey, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu),
      }
    }
    default:
      throw new Error('Unknown Bot bridge operation')
  }
}
