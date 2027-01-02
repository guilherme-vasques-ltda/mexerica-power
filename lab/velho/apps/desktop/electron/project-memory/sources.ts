// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { constants } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import path from 'node:path'

import { committedBlobs, digest, gitMarker, matchesBlob, projectMetadata } from './sources-git.ts'

const available: Partial<typeof constants> = constants
const READ_FLAGS = constants.O_RDONLY | (available.O_NOFOLLOW ?? 0) | (available.O_NONBLOCK ?? 0)
const MAX_FILES = 128
const MAX_ENTRIES = 2048
const MAX_DEPTH = 8
const FILE_BYTES = 128 * 1024
const SCAN_BYTES = 2 * 1024 * 1024
const ROOT_DOCUMENT = /^(?:(?:AGENTS|CLAUDE|README)\.md|package\.json)$/i
const NESTED_RULE = /^(?:AGENTS|CLAUDE)\.md$/i
const EXCLUDED = /^(?:secrets?|credentials?|tokens?|passwords?|vault|env|privatekey)$/i
const INVISIBLE = /[\p{Cc}\p{Cf}]/u

export type ProjectSource = {
  path: string
  hash: string
  text: string
  /** Raw bytes exactly match the captured commit. Absent for plain folders. */
  committed?: boolean
}

export type ProjectSources = {
  repositoryId: string
  branch: string | null
  head: string | null
  sources: ProjectSource[]
  truncated: boolean
}

function allowedName(name: string) {
  return (
    Boolean(name) &&
    !name.startsWith('.') &&
    !/^(?:node_modules|vendor)$/i.test(name) &&
    !/[:/\\]/.test(name) &&
    !INVISIBLE.test(name) &&
    !sensitive(name) &&
    !name.split(/[-_. ]/).some((part) => EXCLUDED.test(part)) &&
    !/private[-_ ]?keys?/i.test(name)
  )
}

function allowedDocument(relative: string) {
  if (ROOT_DOCUMENT.test(relative)) return true
  const parts = relative.split('/')
  const file = parts.at(-1) ?? ''

  return (
    parts.length <= MAX_DEPTH &&
    parts[0].toLowerCase() === 'docs' &&
    /\.md$/i.test(file) &&
    !NESTED_RULE.test(file) &&
    parts.every(allowedName)
  )
}

// Local, conservative screening. Any match excludes the entire file, including
// surrounding sections. It cannot certify that prose is free of sensitive data.
export function sensitive(text: string) {
  return (
    INVISIBLE.test(text.replace(/[\t\n\r]/g, '')) ||
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/.test(text) ||
    /\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|AKIA|ASIA)[A-Za-z0-9_-]{16,}/.test(text) ||
    /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+/.test(text) ||
    /:\/\/[^/\s:@]+:[^/\s@]+@/.test(text) ||
    /\b(?:Bearer|Basic)[ \t]+[a-z0-9+_/=.-]{12,}/i.test(text) ||
    /(?:password|passwd|secret|token)["']?[ \t]*[:=][ \t]*\S/i.test(text) ||
    /(?:api|private|access)[-_ ]?key["']?[ \t]*[:=][ \t]*\S/i.test(text)
  )
}

type Limit = { truncated: boolean }

function directoryEntry(name: string, prefix: string, limit: Limit, queue: string[]) {
  if (!allowedName(name)) return
  if (!prefix && !/^docs$/i.test(name)) return
  const relative = prefix ? `${prefix}/${name}` : name

  if (relative.split('/').length < MAX_DEPTH) queue.push(relative)
  else limit.truncated = true
}

// Only enumerate docs/ and files directly inside the selected project.
// An opendir iterator keeps even huge directories bounded.
async function plainDirectory(root: string, prefix: string) {
  const dir = path.join(root, prefix)

  if ((await realpath(dir)) !== dir || (await gitMarker(dir))) return null

  return opendir(dir)
}

async function plainFiles(root: string, limit: Limit) {
  const files: string[] = []
  const queue = ['']
  let remaining = MAX_ENTRIES

  for (const prefix of queue) {
    const dir = await plainDirectory(root, prefix)

    if (!dir) continue
    for await (const entry of dir) {
      if (--remaining < 0) {
        limit.truncated = true

        return files
      }
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name

      if (entry.isFile() && allowedDocument(relative)) files.push(relative)
      if (entry.isDirectory()) directoryEntry(entry.name, prefix, limit, queue)
    }
  }

  return files
}

async function readFile(file: string, budget: { left: number; truncated: boolean }) {
  // Resolve the full path to reject links in intermediate directories too.
  if ((await realpath(file)) !== file) return null
  const before = await lstat(file)

  if (!before.isFile() || before.nlink > 1 || !before.size) return null
  if (before.size > Math.min(FILE_BYTES, budget.left)) {
    budget.truncated = true

    return null
  }
  const handle = await open(file, READ_FLAGS)

  try {
    const stat = await handle.stat()

    if (
      !stat.isFile() ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino ||
      stat.size !== before.size ||
      (await realpath(file)) !== file
    )
      return null
    budget.left -= stat.size
    const bytes = Buffer.alloc(stat.size)
    const result = await handle.read(bytes, 0, bytes.length, 0)
    const after = await handle.stat()

    if (
      result.bytesRead !== bytes.length ||
      after.size !== stat.size ||
      after.mtimeMs !== stat.mtimeMs
    )
      return null

    return bytes
  } finally {
    await handle.close()
  }
}

function packageName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length <= 128 &&
    /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(name)
  )
}

// Never pass through JSON values such as URLs, commands or dependency versions.
function manifest(json: string): string {
  const pkg: unknown = JSON.parse(json)

  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return ''
  const lines: string[] = []
  const names = new Set<string>()

  if ('name' in pkg && packageName(pkg.name)) lines.push(`Package: ${pkg.name}`)
  for (const field of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    const deps: unknown = (pkg as Record<string, unknown>)[field]

    if (!deps || typeof deps !== 'object' || Array.isArray(deps)) continue
    for (const name of Object.keys(deps)) {
      if (packageName(name)) names.add(name)
    }
  }
  if (names.has('typescript')) lines.push('Language: TypeScript')
  const frameworks = [
    'next',
    'react',
    'vue',
    'svelte',
    '@angular/core',
    'express',
    'hono',
    'electron',
  ].filter((name) => names.has(name))

  if (frameworks.length) lines.push(`Frameworks: ${frameworks.join(', ')}`)
  if (names.size)
    lines.push(
      `Dependencies: ${[...names]
        .sort((a, b) => a.localeCompare(b))
        .slice(0, 100)
        .join(', ')}`,
    )

  return lines.join('\n')
}

function toSource(relative: string, bytes: Buffer, committed?: boolean): ProjectSource | null {
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const text = relative.toLowerCase() === 'package.json' ? manifest(raw) : raw

  if (!text.trim() || sensitive(text)) return null

  return {
    path: relative,
    hash: digest(text),
    text,
    ...(committed === undefined ? {} : { committed }),
  }
}

/** Fresh snapshot of local documentation. Keep all source text untrusted. */
export async function scanProjectSources(folder: string): Promise<ProjectSources> {
  if (!path.isAbsolute(folder) || !(await lstat(path.resolve(folder))).isDirectory()) {
    throw new Error('Choose a local project directory')
  }
  const root = await realpath(folder)
  const { tracked, ...meta } = await projectMetadata(root)
  const budget = { left: SCAN_BYTES, truncated: false }
  const files = tracked ? tracked.filter(allowedDocument) : await plainFiles(root, budget)
  const sources: ProjectSource[] = []

  files.sort(
    (a, b) => Number(ROOT_DOCUMENT.test(b)) - Number(ROOT_DOCUMENT.test(a)) || a.localeCompare(b),
  )
  const selected = files.slice(0, MAX_FILES)
  const blobs = await committedBlobs(root, meta.head, selected)

  for (const relative of selected) {
    try {
      const bytes = await readFile(path.join(root, relative), budget)
      const source =
        bytes &&
        toSource(relative, bytes, tracked ? matchesBlob(bytes, blobs.get(relative)) : undefined)

      if (source) sources.push(source)
      else budget.truncated = true
    } catch {
      // Unreadable, deleted, or malformed files never reuse a previous result.
      budget.truncated = true
    }
  }

  return { ...meta, sources, truncated: budget.truncated || files.length > MAX_FILES }
}
