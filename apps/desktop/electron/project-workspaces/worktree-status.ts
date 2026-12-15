// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { lstat } from 'node:fs/promises'
import path from 'node:path'

import { digest } from '../project-memory/sources-git.ts'

import { commitOf, inspectGit, verifyGitConfig } from './git.ts'
import { isInside, oidPattern } from './paths.ts'
import { Serial, missingFile } from './store.ts'

import type {
  WorktreeRecord,
  WorktreeStatus,
} from '../../src/mexerica/project-workspaces/contract.ts'

export const emptyStatus = (id: string): WorktreeStatus => ({
  id,
  branch: null,
  head: null,
  dirty: false,
  staged: 0,
  modified: 0,
  untracked: 0,
  ignored: 0,
  ahead: null,
  behind: null,
  conflicts: [],
  operation: null,
  locked: false,
  missing: true,
})

export function parseStatus(raw: string, id: string): WorktreeStatus {
  const result = { ...emptyStatus(id), missing: false }
  const lines = raw.split('\0')

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (line.startsWith('# branch.oid ')) {
      const head = line.slice(13)

      if (oidPattern.test(head)) result.head = head
    } else if (line.startsWith('# branch.head ')) {
      const head = line.slice(14)

      if (head !== '(detached)') result.branch = head
    } else if (line.startsWith('? ')) result.untracked++
    else if (line.startsWith('! ')) result.ignored++
    else if (line.startsWith('u ')) result.conflicts.push(line.split(' ').slice(10).join(' '))
    else if (/^[12] /.test(line)) {
      if (line[2] !== '.') result.staged++
      if (line[3] !== '.') result.modified++
      if (line.startsWith('2')) i++ // The original path of a rename is a separate NUL record.
    }
  }
  result.dirty = Boolean(
    result.staged || result.modified || result.untracked || result.conflicts.length,
  )

  return result
}

export async function gitOperation(root: string): Promise<WorktreeStatus['operation']> {
  const marker = async (name: string) => {
    const location = (
      await inspectGit(root, 'rev-parse', '--path-format=absolute', '--git-path', name)
    ).trimEnd()

    return lstat(location).then(
      () => true,
      (error: unknown) => {
        if (missingFile(error)) return false
        throw error
      },
    )
  }
  const [merge, apply, ...other] = await Promise.all(
    [
      'rebase-merge',
      'rebase-apply',
      'MERGE_HEAD',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
      'sequencer',
      'BISECT_LOG',
    ].map(marker),
  )

  if (merge || apply) return 'rebase'

  return other.some(Boolean) ? 'other' : null
}

export async function checkoutStatus(root: string, id: string) {
  const raw = await statusText(root)

  return { ...parseStatus(raw, id), operation: await gitOperation(root) }
}

async function statusText(root: string, all = false) {
  await verifyGitConfig(root)

  return inspectGit(
    root,
    'status',
    '--porcelain=v2',
    '-z',
    '--branch',
    all ? '--ignored=traditional' : '--ignored=matching',
    all ? '--untracked-files=all' : '--untracked-files=normal',
    '--ignore-submodules=none',
  )
}

export async function removalFingerprint(root: string) {
  const raw = await statusText(root, true)
  const entries = raw.split('\0')
  const fingerprints: string[] = []

  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]
    const kind = entry[0]

    if (!kind || kind === '#') continue
    const columns = kind === '1' ? 8 : kind === '2' ? 9 : kind === 'u' ? 10 : 1
    const relative = entry.split(' ').slice(columns).join(' ')
    const filename = path.resolve(root, relative)

    if (!isInside(root, filename) || filename === root)
      throw new Error('Unexpected Git status path')
    const stat = await lstat(filename, { bigint: true }).catch((error: unknown) => {
      if (missingFile(error)) return null
      throw error
    })

    if (
      stat?.isDirectory() &&
      (kind === '!' || kind === '?' || entry.startsWith('1 ') || entry.startsWith('2 '))
    )
      throw new Error('Worktree contains a nested repository or submodule')
    fingerprints.push(stat ? [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') : '')
    if (kind === '2') index++
  }

  return digest(raw + fingerprints.join('\0'))
}

export async function worktreeStatus(root: string, id: string, baseBranch: string) {
  const status = await checkoutStatus(root, id)
  const base = await commitOf(root, `refs/heads/${baseBranch}`)

  if (base && status.head) {
    const counts = await inspectGit(
      root,
      'rev-list',
      '--left-right',
      '--count',
      `${base}...${status.head}`,
    )
    const [behind, ahead] = counts.trim().split(/\s+/).map(Number)

    if (Number.isSafeInteger(ahead) && Number.isSafeInteger(behind))
      Object.assign(status, { ahead, behind })
  }

  return status
}

export async function verifiedWorktreeStatus(
  record: WorktreeRecord,
  verify: () => Promise<{ git: { locked: boolean } }>,
) {
  if (record.state !== 'ready') return emptyStatus(record.id)
  const verified = await verify().catch(() => null)

  if (!verified) return emptyStatus(record.id)
  const status = await worktreeStatus(record.worktreeRoot, record.id, record.baseBranch)

  return { ...status, locked: verified.git.locked }
}

const queue = new Serial()

export class WorktreeStatusCache {
  private readonly cached = new Map<string, { expires: number; status: Promise<WorktreeStatus> }>()

  read(id: string, load: () => Promise<WorktreeStatus>) {
    const previous = this.cached.get(id)

    if (previous && previous.expires > Date.now()) return previous.status
    const status = queue.run('status', load)
    const current = { expires: Infinity, status }

    this.cached.set(id, current)
    void status.then(
      () => {
        current.expires = Date.now() + 2000
      },
      () => {
        if (this.cached.get(id) === current) this.cached.delete(id)
      },
    )

    return status
  }

  clear(id: string) {
    this.cached.delete(id)
  }
}
