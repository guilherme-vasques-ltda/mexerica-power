export type CapyTarget = { revision: string; captain: string; projectId: string | null }

/** One Capy source shown under a team project in Tasks (MEP-1940). */
export type CapyLinkSource = 'captain' | 'project'

export type PersonalCapyOp =
  | { kind: 'capy-tree'; revision?: string }
  | { kind: 'capy-sources'; revision: string }
  | {
      kind: 'capy-link'
      revision: string
      source: CapyLinkSource
      sourceId: string
      mexericaProject: string | null
    }
  | { kind: 'capy-captains'; revision?: string; cursor?: string; pinned?: string[] }
  | (CapyTarget & { kind: 'capy-history'; after?: string; before?: string; files?: true })
  | (CapyTarget & CapySaveFile)
  | (CapyTarget & { kind: 'capy-crew' })
  | (CapyTarget & { kind: 'capy-subagents'; thread: string; after?: string })
  | (CapyTarget & { kind: 'capy-send'; text: string; clientKey: string })

/** One delivered file, as the person confirmed it, into a folder of their own Drive. */
export type CapySaveFile = {
  kind: 'capy-save-file'
  after?: string
  before?: string
  message: string
  file: string
  folder: string
  expected: { name: string; size: number; version?: string; mark?: string }
}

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

  const page = () => {
    if (op.before !== undefined && op.after !== undefined) throw new Error('Invalid page')

    return {
      ...(op.after === undefined ? {} : { after: match(op.after, /^[\w-]{13,26}$/u) }),
      ...(op.before === undefined ? {} : { before: match(op.before, /^[\w-]{13,26}$/u) }),
    }
  }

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
      return { kind: op.kind, ...target(), ...page(), ...(op.files === true && { files: true }) }
    case 'capy-save-file': {
      const seen = (op.expected ?? {}) as Partial<CapySaveFile['expected']>
      const { name, size, version, mark } = seen

      if (
        typeof name !== 'string' ||
        name.length > 255 ||
        !Number.isSafeInteger(size) ||
        (version !== undefined && (typeof version !== 'string' || version.length > 100)) ||
        typeof op.folder !== 'string' ||
        op.folder.length > 1024
      )
        throw new Error('Invalid Capy file')

      return {
        kind: op.kind,
        ...target(),
        ...page(),
        message: remoteId(op.message),
        file: remoteId(op.file),
        folder: op.folder,
        expected: {
          name,
          size: size!,
          ...(version === undefined ? {} : { version }),
          ...(mark === undefined ? {} : { mark: match(mark, /^[a-f0-9]{64}$/u) }),
        },
      }
    }
    case 'capy-crew':
      return { kind: op.kind, ...target() }
    case 'capy-tree':
      return { kind: op.kind, ...(op.revision === undefined ? {} : { revision: revision() }) }
    case 'capy-sources':
      return { kind: op.kind, revision: revision() }
    case 'capy-link':
      if (op.source !== 'captain' && op.source !== 'project') throw new Error('Invalid Capy source')

      return {
        kind: op.kind,
        revision: revision(),
        source: op.source,
        sourceId: remoteId(op.sourceId),
        mexericaProject:
          op.mexericaProject === null
            ? null
            : match(op.mexericaProject, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu),
      }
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
