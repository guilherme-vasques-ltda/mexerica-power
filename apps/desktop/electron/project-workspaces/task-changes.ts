// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { commitOf, inspectGit, inspectGitLarge, verifyGitConfig } from './git.ts'
import { oidPattern } from './paths.ts'
import {
  MAX_FILES,
  limitTotalPatches,
  readUntracked,
  trackedEntries,
} from './task-changes-files.ts'
import { parseNameStatus, parseNumstat, parsePatches } from './task-changes-parse.ts'
import { gitOperation } from './worktree-status.ts'

import type { TaskChanges } from '../../shared/mexerica/task-changes.ts'

type TaskWorktree = { state: string; worktreeRoot: string; baseBranch: string; baseCommit: string }

function diffFlags(ignoreWhitespace: boolean) {
  return [
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--find-renames',
    ...(ignoreWhitespace ? ['--ignore-all-space'] : []),
  ]
}

export async function resolveBase(root: string, record: TaskWorktree) {
  try {
    const merged = (
      await inspectGit(root, 'merge-base', `refs/heads/${record.baseBranch}`, 'HEAD')
    ).trim()

    if (oidPattern.test(merged)) return merged
  } catch {
    // Fall back to the recorded base commit when the branch is gone.
  }
  if (!oidPattern.test(record.baseCommit)) return null
  const resolved = await commitOf(root, record.baseCommit)

  return resolved ?? null
}

export async function taskChanges(
  record: TaskWorktree,
  options: { ignoreWhitespace: boolean },
): Promise<TaskChanges> {
  if (record.state !== 'ready') return { state: 'unavailable', reason: 'missing' }
  const root = record.worktreeRoot

  if (await gitOperation(root)) return { state: 'unavailable', reason: 'busy' }
  await verifyGitConfig(root)
  const base = await resolveBase(root, record)

  if (!base) return { state: 'unavailable', reason: 'no-base' }
  const flags = diffFlags(options.ignoreWhitespace)
  const [nameStatus, numstat, untrackedOutput] = await Promise.all([
    inspectGitLarge(root, 'diff', '--name-status', '-z', ...flags, base, '--'),
    inspectGitLarge(root, 'diff', '--numstat', '-z', ...flags, base, '--'),
    inspectGitLarge(root, 'ls-files', '--others', '--exclude-standard', '-z'),
  ])
  const counts = parseNumstat(numstat)
  // Some Git versions keep whitespace-only files in --name-status; --numstat always leaves them out.
  const tracked = parseNameStatus(nameStatus).filter(
    (entry) => !options.ignoreWhitespace || entry.status !== 'modified' || counts.has(entry.path),
  )
  const untracked = untrackedOutput.split('\0').filter(Boolean)
  const totalFiles = tracked.length + untracked.length
  const selectedTracked = tracked.slice(0, MAX_FILES)
  const remaining = Math.max(0, MAX_FILES - selectedTracked.length)
  const selectedUntracked = untracked.slice(0, remaining)
  const omittedFiles = Math.max(0, totalFiles - MAX_FILES)
  let patches = new Map<string, string>()
  let patchesTooLarge = false

  if (selectedTracked.length > 0) {
    const pathspecs = [
      ...new Set(
        selectedTracked.flatMap((entry) =>
          entry.previousPath ? [entry.previousPath, entry.path] : [entry.path],
        ),
      ),
    ].map((file) => `:(literal)${file}`)
    const diffOutput = await inspectGitLarge(
      root,
      'diff',
      ...flags,
      '-U3',
      base,
      '--',
      ...pathspecs,
    ).catch(() => null)

    if (diffOutput === null) patchesTooLarge = true
    else patches = parsePatches(diffOutput)
  }
  const files = trackedEntries(selectedTracked, counts, patches, patchesTooLarge)

  for (const file of selectedUntracked) {
    const entry = await readUntracked(root, file)

    if (entry) files.push(entry)
  }
  const truncated = limitTotalPatches(files) || patchesTooLarge

  return { state: 'ready', base, files, omittedFiles, truncated }
}
