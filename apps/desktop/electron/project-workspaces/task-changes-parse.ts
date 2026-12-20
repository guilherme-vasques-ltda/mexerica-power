// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ChangedFileStatus } from '../../src/mexerica/project-workspaces/contract.ts'

export type TrackedDescriptor = {
  path: string
  previousPath?: string
  status: ChangedFileStatus
}

export type Counts = { additions: number; deletions: number; binary: boolean }

export function parseNameStatus(output: string) {
  const tokens = output.split('\0')
  const entries: TrackedDescriptor[] = []
  let index = 0

  while (index < tokens.length) {
    const code = tokens[index++]

    if (!code) continue
    if (code.startsWith('R') || code.startsWith('C')) {
      const previousPath = tokens[index++]
      const current = tokens[index++]

      if (!previousPath || !current) break
      entries.push({
        status: code.startsWith('R') ? 'renamed' : 'modified',
        previousPath: code.startsWith('R') ? previousPath : undefined,
        path: current,
      })
    } else {
      const file = tokens[index++]

      if (!file) break
      let status: ChangedFileStatus = 'modified'

      if (code.startsWith('A')) status = 'added'
      else if (code.startsWith('D')) status = 'deleted'
      entries.push({ status, path: file })
    }
  }

  return entries
}

function parseCounts(rawAdditions: string, rawDeletions: string): Counts {
  const binary = rawAdditions === '-' || rawDeletions === '-'
  const additions = binary ? 0 : Number(rawAdditions)
  const deletions = binary ? 0 : Number(rawDeletions)

  return {
    additions: Number.isSafeInteger(additions) ? additions : 0,
    deletions: Number.isSafeInteger(deletions) ? deletions : 0,
    binary,
  }
}

export function parseNumstat(output: string) {
  const tokens = output.split('\0')
  const counts = new Map<string, Counts>()
  let index = 0

  while (index < tokens.length) {
    const token = tokens[index++]

    if (!token) continue
    const firstTab = token.indexOf('\t')
    const secondTab = token.indexOf('\t', firstTab + 1)

    if (firstTab < 0 || secondTab < 0) continue
    const rawAdditions = token.slice(0, firstTab)
    const rawDeletions = token.slice(firstTab + 1, secondTab)
    let filePath = token.slice(secondTab + 1)

    if (!filePath) {
      index++
      filePath = tokens[index++] ?? ''
    }
    if (filePath) counts.set(filePath, parseCounts(rawAdditions, rawDeletions))
  }

  return counts
}

function unquoteGitPath(value: string) {
  if (value.length < 2 || !value.startsWith('"') || !value.endsWith('"')) return value
  const bytes: number[] = []

  for (let index = 1; index < value.length - 1; index++) {
    const character = value[index]

    if (character !== '\\') {
      bytes.push(...Buffer.from(character, 'utf8'))
      continue
    }
    const next = value[++index] ?? ''

    if (/[0-7]/.test(next)) {
      const octal = next + (value[++index] ?? '') + (value[++index] ?? '')

      bytes.push(Number.parseInt(octal, 8))
      continue
    }
    const escapes: Record<string, number> = {
      n: 10,
      t: 9,
      r: 13,
      a: 7,
      b: 8,
      f: 12,
      v: 11,
      '\\': 92,
      '"': 34,
    }

    bytes.push(escapes[next] ?? next.charCodeAt(0))
  }

  return Buffer.from(bytes).toString('utf8')
}

function diffHeaderPath(line: string) {
  const raw = unquoteGitPath(line.slice(4))
  const stripped = raw.startsWith('a/') || raw.startsWith('b/') ? raw.slice(2) : raw

  return stripped === 'dev/null' || stripped === '/dev/null' ? null : stripped
}

export function parsePatches(output: string) {
  const patches = new Map<string, string>()
  const sections = output.startsWith('diff --git ') ? output.split(/(?=^diff --git )/m) : []

  for (const section of sections) {
    const hunkStart = section.indexOf('\n@@ ')

    if (hunkStart < 0) continue
    const headers = section.slice(0, hunkStart).split('\n')
    let filePath: string | null = null

    for (const line of headers) {
      if (!line.startsWith('+++ ')) continue
      const candidate = diffHeaderPath(line.trimEnd())

      if (candidate) {
        filePath = candidate
        break
      }
    }
    if (!filePath) {
      for (const line of headers) {
        if (!line.startsWith('--- ')) continue
        const candidate = diffHeaderPath(line.trimEnd())

        if (candidate) {
          filePath = candidate
          break
        }
      }
    }
    if (filePath) patches.set(filePath, section.slice(hunkStart + 1))
  }

  return patches
}
