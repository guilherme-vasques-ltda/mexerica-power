import { posix, win32 } from 'node:path'

import { askedChanges } from '@/mexerica/file-approval/changes'

import type { AskedChange } from '../../../../../packages/file-changes/src/title.ts'

export type LineRange = readonly [number, number]
export type FileTouch = { path: string; mode: 'read' | 'write'; range?: LineRange }
type ReportedPatch = { path: string; ranges: LineRange[] }

type FileToolEvidence = {
  nonFileKind?: true
  fileKind?: 'read' | 'edit'
  fileLocations?: string[]
  filePatch?: ReportedPatch
  /** What a call with no input of its own changes, for its approval; none if not all is known. */
  fileChanges?: AskedChange[]
}

type ToolActivity = {
  title: string
  mcpToolId?: string
  rawInput?: unknown
  acpCall?: FileToolEvidence & {
    tool?: string
    didNotRun?: true
  }
}

const unsafe = /[\p{C}\p{Zl}\p{Zp}]/u
const drivePath = /^[a-z]:\//i
const nativeReads = new Set(['Read', 'read', 'read_file', 'readFile'])
const nativeWrites = new Set(['Edit', 'Write', 'MultiEdit', 'edit', 'write', 'multi_edit'])

export function workspaceRoot(value: string | undefined): string | undefined {
  if (!value || value.length > 4096 || unsafe.test(value)) return
  const windows = value.replaceAll('\\', '/')

  if (drivePath.test(windows)) {
    const root = win32.normalize(windows).replaceAll('\\', '/').replace(/\/$/, '')

    return root.length > 2 ? root[0]!.toUpperCase() + root.slice(1) : undefined
  }
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return
  const root = posix.normalize(value).replace(/\/$/, '')

  return root || undefined
}

export function relativeFile(root: string, value: string): string | undefined {
  if (!value || value.length > 4096 || unsafe.test(value)) return
  const windows = drivePath.test(root)
  let file = windows ? value.replaceAll('\\', '/') : value

  if (file.startsWith('//') || /^[a-z]:(?!\/)/i.test(file)) return
  if (drivePath.test(file)) file = file[0]!.toUpperCase() + file.slice(1)
  if (file.startsWith('/') || drivePath.test(file)) {
    if (!file.startsWith(`${root}/`)) return
    file = file.slice(root.length + 1)
  }
  const parts: string[] = []

  for (const part of file.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.length) return
      parts.pop()
    } else {
      if (windows && (part.includes(':') || /[. ]$/.test(part))) return
      parts.push(part)
    }
  }
  const relative = parts.join('/')

  return relative && relative.length <= 240 ? relative : undefined
}

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 1_000_000_000

function interval(value: Record<string, unknown>): LineRange | undefined {
  const start = value.start_line ?? value.startLine
  const end = value.end_line ?? value.endLine

  if (positive(start) && positive(end) && end >= start) return [start, end]
}

function changedLines(hunk: unknown): LineRange[] | undefined {
  const { oldStart, lines } = fields(hunk)

  if (!positive(oldStart) || !Array.isArray(lines) || lines.length > 512) return
  let line = oldStart
  let start: number | undefined
  let end: number | undefined
  const ranges: LineRange[] = []
  const close = () => {
    if (start !== undefined && end !== undefined) ranges.push([start, end])
    start = undefined
    end = undefined
  }

  for (const raw of lines) {
    if (typeof raw !== 'string') return
    const kind = raw[0]

    if (kind === '+' || kind === '-') {
      start ??= line
      end ??= line
      if (kind === '-') end = line++
    } else if (kind === ' ') {
      close()
      line++
    } else if (kind !== '\\') return
  }
  close()

  return ranges
}

function reportedFilePatch(value: unknown): ReportedPatch | undefined {
  const { filePath, structuredPatch } = fields(value)

  if (typeof filePath !== 'string' || filePath.length > 4096 || !Array.isArray(structuredPatch))
    return
  if (structuredPatch.length > 12) return { path: filePath, ranges: [] }
  const ranges: LineRange[] = []

  for (const hunk of structuredPatch) {
    const changed = changedLines(hunk)

    if (!changed || ranges.length + changed.length > 12) return { path: filePath, ranges: [] }
    ranges.push(...changed)
  }

  if (ranges.length) return { path: filePath, ranges }
}

function fileLocations(value: unknown, diffOnly = false): string[] {
  if (!Array.isArray(value)) return []

  return value.slice(0, 12).flatMap((location) => {
    const { path, type } = (location ?? {}) as { path?: unknown; type?: string }

    return (!diffOnly || type === 'diff') && typeof path === 'string' && path.length <= 4096
      ? [path]
      : []
  })
}

export function fileToolEvidence(
  payload: Record<string, unknown>,
  tool: string | undefined,
  response: unknown,
): FileToolEvidence {
  const { kind } = payload
  const files = kind === 'read' || kind === 'edit' ? fileLocations(payload.locations) : []
  const locations = kind === 'edit' && !files.length ? fileLocations(payload.content, true) : files
  const filePatch =
    tool === 'Edit' || tool === 'MultiEdit' ? reportedFilePatch(response) : undefined
  const fileChanges =
    kind === 'edit' && payload.rawInput === undefined
      ? askedChanges(payload.content, true)
      : undefined

  return {
    ...(kind === 'read' || kind === 'edit' ? { fileKind: kind } : {}),
    ...(typeof kind === 'string' && kind !== 'read' && kind !== 'edit'
      ? { nonFileKind: true as const }
      : {}),
    ...(locations.length ? { fileLocations: locations } : {}),
    ...(filePatch ? { filePatch } : {}),
    ...(fileChanges ? { fileChanges } : {}),
  }
}

function readRange(value: Record<string, unknown>, name: string): LineRange | undefined {
  if (name !== 'Read') return interval(value)
  const start = value.offset ?? 1
  const count = value.limit

  if (positive(start) && positive(count) && positive(start + count - 1))
    return [start, start + count - 1]

  return interval(value)
}

export function fileToolMode(update: ToolActivity): FileTouch['mode'] | undefined {
  if (update.mcpToolId || update.acpCall?.didNotRun || update.acpCall?.nonFileKind) return
  const name = update.acpCall?.tool ?? update.title

  if (nativeReads.has(name)) return 'read'
  if (nativeWrites.has(name)) return 'write'
  if (update.acpCall?.tool) return
  if (update.acpCall?.fileKind === 'read') return 'read'
  if (update.acpCall?.fileKind === 'edit') return 'write'
}

export function fileTouches(
  root: string,
  update: ToolActivity,
  mode: FileTouch['mode'],
): FileTouch[] {
  const input = fields(update.rawInput)
  const direct = input.file_path ?? input.filePath ?? input.path
  const name = update.acpCall?.tool ?? update.title
  const native = nativeReads.has(name) || nativeWrites.has(name)
  const paths = new Set(update.acpCall?.fileLocations)
  const patch = update.acpCall?.filePatch

  if (patch && mode === 'write') {
    const path = relativeFile(root, patch.path)

    if (!path) return []

    return patch.ranges.length
      ? patch.ranges.map((range) => ({ path, mode, range }))
      : [{ path, mode }]
  }

  if (typeof direct === 'string' && (native || paths.size === 0)) paths.add(direct)
  const ranges = Array.isArray(input.edits)
    ? input.edits.length <= 12
      ? input.edits.map((edit: unknown) => interval(fields(edit)))
      : [undefined]
    : [mode === 'read' ? readRange(input, name) : interval(input)]
  const known = ranges.length > 0 && ranges.every((range) => range !== undefined)
  const touches: FileTouch[] = []

  for (const value of paths) {
    const path = relativeFile(root, value)

    if (!path) continue
    if (known && paths.size === 1) {
      for (const range of ranges) touches.push({ path, mode, range })
    } else touches.push({ path, mode })
    if (touches.length >= 12) break
  }

  return touches
}
