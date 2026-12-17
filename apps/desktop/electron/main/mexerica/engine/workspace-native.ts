import {
  listFrom,
  readFrom,
  refuse,
  safeName,
  scopeParts,
  withEntry,
  withWorkspaceScope,
} from './workspace-read-scope.ts'

import type { Pinned } from './workspace-read-scope.ts'

export type NativeReader = {
  read: (root: string, relative: string, limit: number) => Buffer
  list: (root: string, relative: string, limit: number) => { names: string[]; visited: number }
  kind: (root: string, relative: string) => 'file' | 'directory' | 'skip'
}

type NativeEntry = { api: NativeReader; root: string; relative: string; kind: 'file' | 'directory' }
export type Entry = Pinned | NativeEntry

export const regular = (entry: Entry) =>
  'api' in entry ? entry.kind === 'file' : entry.stat.isFile()

export async function withRoot<T>(
  root: string,
  parts: string[],
  api: NativeReader | undefined,
  run: (entry: Entry, relative: string) => Promise<T>,
) {
  if (!api) return withWorkspaceScope(root, parts, run)
  const normalized = /^[a-z]:\\/iu.test(root) ? root.slice(2).replaceAll('\\', '/') : root

  scopeParts(normalized, true)
  const relative = parts.join('/') || '.'
  const kind = api.kind(root, relative)

  if (kind !== 'file' && kind !== 'directory') return refuse()

  return run({ api, root, relative, kind }, parts.join('/'))
}

export async function withChild(entry: Entry, name: string, run: (entry: Entry) => Promise<void>) {
  if (!('api' in entry)) return withEntry(entry, name, run)
  const { api, root } = entry
  const relative = entry.relative === '.' ? name : `${entry.relative}/${name}`
  const kind = api.kind(root, relative)

  if (kind === 'file' || kind === 'directory') await run({ api, root, relative, kind })
}

export async function entries(entry: Entry, width: number) {
  if (!('api' in entry)) return listFrom(entry, width)
  const { names, visited } = entry.api.list(entry.root, entry.relative, width)

  if (visited < names.length || names.length > width || visited > width + 1) return refuse()

  return { names: names.filter(safeName).sort((a, b) => a.localeCompare(b, 'en')), visited }
}

export async function contents(entry: Entry, limit: number) {
  if (!('api' in entry)) return readFrom(entry, limit)
  const bytes = entry.api.read(entry.root, entry.relative, limit)

  if (!Buffer.isBuffer(bytes) || bytes.length > limit) return refuse()

  return bytes
}
