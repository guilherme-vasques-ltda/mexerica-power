import { createHash } from 'node:crypto'

import { editPath, specialTarget } from './workspace-edit-policy-path.ts'

export { isWorkspaceEditPathAllowed } from './workspace-edit-policy-path.ts'

export type WorkspaceEditSnapshot =
  | Readonly<{ kind: 'file'; sha256: string; mode: number }>
  | Readonly<{ kind: 'directory'; mode: number }>

export type WorkspaceEditInput = Readonly<{
  scope: Readonly<{
    owner: string
    actor: string
    team: string
    chat: string
    turn: string
    device: string
    deviceOwner: string
    folder: string
    offerHash: string
    requestId: string
    mode: 'automatic' | 'full-access'
    turnOrigin: 'owner' | 'other'
  }>
  operation: 'edit' | 'write' | 'remove'
  changes: readonly EditChange[]
  diff: string
  priorRemovedFiles: number
  contentSafety: 'safe-to-display' | 'private' | 'unknown'
}>

type EditChange = Readonly<{
  path: string
  before: WorkspaceEditSnapshot | null
  after: WorkspaceEditSnapshot | null
}>

type EditAlert = 'special-target' | 'mode-or-executable' | 'mass-removal' | 'not-owner-turn'

type Refusal = 'invalid-plan' | 'unsafe-path' | 'unsafe-content' | 'device-not-owned'

type SnapshotTuple = ReturnType<typeof snapshotTuple>

export type WorkspaceEditDecision =
  | { decision: 'refuse'; reason: Refusal }
  | { decision: 'allow' | 'ask'; hash: string; alerts: readonly EditAlert[] }

const maxChanges = 1024
const maxDiffBytes = 256 * 1024
const massRemovalLimit = 20
const sha256 = /^[a-f0-9]{64}$/u
const scopeId = /^[a-zA-Z0-9_-]{1,128}$/u
const folderId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u
const invalidPlan = 'invalid-plan'
const operations = new Set<unknown>(['edit', 'write', 'remove'])
const scopeIds = [
  'owner',
  'actor',
  'team',
  'chat',
  'turn',
  'device',
  'deviceOwner',
  'requestId',
] as const

function hasDataKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype: unknown = Object.getPrototypeOf(value)

  return (
    (prototype === Object.prototype || prototype === null) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, 'value'))
  )
}

function permissionBits(mode: unknown): mode is number {
  return typeof mode === 'number' && Number.isInteger(mode) && mode >= 0 && mode <= 0o7777
}

export function snapshotWorkspaceEditFile(bytes: Uint8Array, mode: number): WorkspaceEditSnapshot {
  if (!(bytes instanceof Uint8Array) || !permissionBits(mode))
    throw new Error('WORKSPACE_EDIT_INVALID_SNAPSHOT')

  return { kind: 'file', sha256: createHash('sha256').update(bytes).digest('hex'), mode }
}

function snapshotTuple(
  value: unknown,
): readonly ['file', number, string] | readonly ['directory', number] | null | undefined {
  if (value === null) return null
  if (
    hasDataKeys(value, ['kind', 'mode', 'sha256']) &&
    value.kind === 'file' &&
    typeof value.sha256 === 'string' &&
    sha256.test(value.sha256) &&
    permissionBits(value.mode)
  )
    return ['file', value.mode, value.sha256]

  return hasDataKeys(value, ['kind', 'mode']) &&
    value.kind === 'directory' &&
    permissionBits(value.mode)
    ? ['directory', value.mode]
    : undefined
}

function validScope(scope: unknown): scope is WorkspaceEditInput['scope'] {
  return (
    hasDataKeys(scope, [...scopeIds, 'folder', 'offerHash', 'mode', 'turnOrigin']) &&
    scopeIds.every((key) => typeof scope[key] === 'string' && scopeId.test(scope[key])) &&
    typeof scope.folder === 'string' &&
    folderId.test(scope.folder) &&
    typeof scope.offerHash === 'string' &&
    sha256.test(scope.offerHash) &&
    (scope.mode === 'automatic' || scope.mode === 'full-access') &&
    (scope.turnOrigin === 'owner' || scope.turnOrigin === 'other')
  )
}

function validDiff(diff: unknown): diff is string {
  return (
    typeof diff === 'string' &&
    diff.length > 0 &&
    diff.length <= maxDiffBytes &&
    Buffer.byteLength(diff) <= maxDiffBytes &&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(diff.replaceAll(/[\n\r\t]/gu, ''))
  )
}

function validEffect(
  operation: WorkspaceEditInput['operation'],
  before: SnapshotTuple,
  after: SnapshotTuple,
) {
  if (before === undefined || after === undefined) return false
  if (operation === 'remove') return before !== null && after === null

  return (
    after?.[0] === 'file' &&
    (before === null ? operation === 'write' : before[0] === 'file') &&
    (after[1] & 0o7000) === 0 &&
    !(before?.[1] === after[1] && before[2] === after[2])
  )
}

function modeAlert(before: SnapshotTuple, after: SnapshotTuple) {
  const executableBits = (before?.[0] === 'file' ? before[1] : 0) | (after?.[1] ?? 0)

  return (
    (executableBits & 0o111) !== 0 || (before != null && after != null && before[1] !== after[1])
  )
}

function hasFileAncestor(targets: Map<string, 'file' | 'directory'>) {
  for (const path of targets.keys()) {
    for (let sep = path.indexOf('/'); sep !== -1; sep = path.indexOf('/', sep + 1)) {
      if (targets.get(path.slice(0, sep)) === 'file') return true
    }
  }

  return false
}

function inspectEffects({ operation, changes, priorRemovedFiles }: WorkspaceEditInput) {
  const alerts = new Set<EditAlert>()
  const targets = new Map<string, 'file' | 'directory'>()
  const effects = []

  for (let i = 0; i < changes.length; i += 1) {
    const field = Object.getOwnPropertyDescriptor(changes, i)
    const change: unknown = field?.value

    if (!hasDataKeys(change, ['path', 'before', 'after'])) return { reason: invalidPlan } as const
    const parts = editPath(change.path)

    if (!parts) return { reason: 'unsafe-path' as const }
    const key = parts.join('/')
    const before = snapshotTuple(change.before)
    const after = snapshotTuple(change.after)
    const kind = before?.[0] ?? 'file'

    if (targets.has(key) || !validEffect(operation, before, after))
      return { reason: invalidPlan } as const
    if (kind === 'directory') alerts.add('mass-removal')
    if (specialTarget(parts)) alerts.add('special-target')
    if (modeAlert(before, after)) alerts.add('mode-or-executable')
    targets.set(key, kind)
    effects.push([change.path, before, after])
  }

  if (hasFileAncestor(targets)) return { reason: invalidPlan } as const
  if (operation === 'remove' && priorRemovedFiles > massRemovalLimit - changes.length)
    alerts.add('mass-removal')

  return { alerts, effects }
}

function validPlan(input: unknown): input is WorkspaceEditInput {
  if (
    !hasDataKeys(input, [
      'scope',
      'operation',
      'changes',
      'diff',
      'priorRemovedFiles',
      'contentSafety',
    ])
  )
    return false
  const { scope, operation, changes, priorRemovedFiles } = input

  return (
    validScope(scope) &&
    operations.has(operation) &&
    Array.isArray(changes) &&
    changes.length > 0 &&
    changes.length <= maxChanges &&
    typeof priorRemovedFiles === 'number' &&
    Number.isSafeInteger(priorRemovedFiles) &&
    priorRemovedFiles >= 0
  )
}

function refuse(reason: Refusal): WorkspaceEditDecision {
  return { decision: 'refuse', reason }
}

export function evaluateWorkspaceEdit(input: WorkspaceEditInput): WorkspaceEditDecision {
  if (!validPlan(input)) return refuse(invalidPlan)
  const { scope, operation, diff, priorRemovedFiles, contentSafety } = input

  if (scope.deviceOwner !== scope.owner) return refuse('device-not-owned')
  if (contentSafety !== 'safe-to-display' || !validDiff(diff)) return refuse('unsafe-content')
  const inspected = inspectEffects(input)

  if (inspected.reason) return refuse(inspected.reason)
  const { alerts, effects } = inspected
  const ownerTurn = scope.actor === scope.owner && scope.turnOrigin === 'owner'

  if (!ownerTurn) alerts.add('not-owner-turn')

  const decision = !ownerTurn || (scope.mode === 'automatic' && alerts.size > 0) ? 'ask' : 'allow'
  const binding = JSON.stringify([
    'mexerica-workspace-edit-v1',
    scopeIds.map((key) => scope[key]),
    scope.folder,
    scope.offerHash,
    scope.mode,
    scope.turnOrigin,
    operation,
    effects,
    diff,
    priorRemovedFiles,
  ])
  const hash = createHash('sha256').update(binding).digest('hex')

  return { decision, hash, alerts: [...alerts] }
}
