// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { checkManifest, checkPath, checkPaths, limits } from './zip-rules.ts'

import type { MigrationNote, MigrationSource } from '../../../shared/mexerica/bot-migration.ts'

export type Row = Record<string, unknown>
export type Assets = Map<string, Uint8Array>
type NoteCode =
  | 'missing'
  | 'invalid'
  | 'archived'
  | 'duplicate'
  | 'limit'
  | 'shared'
  | 'group-memory'
  | 'missing-member'
  | 'history'
  | 'unsupported'
  | 'conflict'
  | 'flow'
  | 'event'
export type Note = (kind: MigrationNote['kind'], name: NoteCode, count?: number) => void

// No source labels, paths or free text in the report.
export function report() {
  const notes: MigrationNote[] = []
  const note: Note = (kind, name, count = 1) => {
    if (count <= 0) return
    const entry = notes.find((item) => item.kind === kind && item.name === name)

    if (entry) entry.count += count
    else notes.push({ kind, name, count })
  }

  return { notes, note }
}

export function invalid(): never {
  throw new Error('Invalid bot migration manifest')
}

export function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()

  return value as Row
}

export function list(value: unknown): unknown[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) invalid()

  return value
}

export function text(value: unknown): string {
  if (typeof value !== 'string' || /\p{Cs}/u.test(value) || value.includes('\0')) invalid()

  return value
}

export function label(value: unknown): string {
  const name = text(value).trim()

  if (!name || /\p{Cc}/u.test(name)) invalid()

  return name
}

export function pathOf(value: unknown): string {
  const path = text(value)

  checkPath(path)
  if (
    ['manifest.json', 'openbot-import.json', 'openbot-transfer.json'].includes(path.toLowerCase())
  )
    invalid()

  return path
}

export function keys(prefix: string) {
  const taken = new Set<string>()
  let sequence = 0

  return (raw: string) => {
    let key = raw

    if (key.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(key) || taken.has(key)) {
      do {
        key = `${prefix}-${String(++sequence)}`
      } while (taken.has(key))
    }
    taken.add(key)

    return key
  }
}

export function dateTime(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 64) return
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/u.test(value)) return
  if (Number.isFinite(Date.parse(value))) return value
}

function readManifest(input: Assets) {
  checkManifest(input.keys())
  checkPaths(input.keys())
  const native = input.has('manifest.json')
  const transfer = input.has('openbot-transfer.json')
  const file = transfer ? 'openbot-transfer.json' : 'openbot-import.json'
  const bytes = input.get(native ? 'manifest.json' : file)

  if (!bytes || bytes.byteLength > limits.manifestBytes) invalid()
  try {
    const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))

    return { native, transfer, root: row(data) }
  } catch {
    // A JSON syntax error may include an excerpt from the source.
    return invalid()
  }
}

export function readSource(input: Assets, note: Note) {
  const { native, transfer, root } = readManifest(input)
  const openFormat = transfer ? 'openbot-instance-transfer' : 'openbot-agent-import'
  const origin = row(root.source)

  if (root.version !== 1 || root.format !== (native ? 'nuphos-bot-bundle' : openFormat)) invalid()
  if (native && origin.application !== 'grok-bot') {
    if (
      ['mexerica-backup', 'mexerica-package', 'nuphos-template'].includes(text(origin.application))
    )
      return null

    return invalid()
  }
  if (!native && !transfer && origin.app !== 'grok-bot') invalid()
  const source: MigrationSource = {
    application: 'mexerica-migration',
    origin: transfer ? 'openbot' : 'grok-bot',
  }

  if (origin.exportedAt != null) {
    const stamp = dateTime(text(origin.exportedAt))

    if (stamp) source.exportedAt = stamp
    else note('settings', 'invalid')
  }

  return { native, transfer, root, source }
}
