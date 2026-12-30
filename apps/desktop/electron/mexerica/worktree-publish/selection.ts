// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'
import { open, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'

import { commitOf, mutateGit } from '../../project-workspaces/git.ts'
import { GithubGitError, localGit, localGitPaths } from '../github-git/network.ts'
import { blockedSecretPaths } from '../github-git/secrets.ts'

import { installObjects, publicationPaths, withSnapshot } from './snapshot-index.ts'

import type { GitOptions } from './snapshot-index.ts'

import type {
  PublishPreview,
  PublishScope,
  PublishSelection,
} from '../../../shared/mexerica/worktree-publish.ts'
import type { StoredWorktree, WorktreeStatus } from '../../project-workspaces/registry.ts'

type ReadStatus = () => Promise<WorktreeStatus>

export function selectionChanged() {
  return new GithubGitError('selection-changed', 'Changes no longer match the preview')
}

async function inspectSelection(
  record: StoredWorktree,
  readStatus: ReadStatus,
  options: GitOptions,
  requested?: PublishScope,
) {
  const root = record.worktreeRoot
  const status = await readStatus()
  const head = status.head
  const base = await commitOf(root, `refs/heads/${record.baseBranch}`)

  if (!head || !base || status.ahead === null)
    throw new GithubGitError('unavailable', 'Copy or main project branch is unavailable')
  const headTree = (await localGit(root, ['rev-parse', `${head}^{tree}`], options)).trim()
  const stagedTree = (await localGit(root, ['write-tree'], options)).trim()
  const defaultScope: PublishScope =
    stagedTree !== headTree ? 'staged' : status.dirty ? 'all' : 'saved'
  const scope = requested ?? defaultScope

  if (scope !== defaultScope && !(scope === 'saved' && status.ahead > 0)) throw selectionChanged()
  let tree = headTree

  if (scope === 'staged') {
    tree = stagedTree
    const folder = record.relativeProjectPath.split(path.sep).join('/')

    if (folder && folder !== '.') {
      const outside = await diffFiles(root, headTree, tree, options, [
        `:(top,exclude,literal)${folder}`,
      ])

      if (outside.length)
        throw new GithubGitError(
          'selection-outside-folder',
          'Git selection includes files outside this folder',
        )
    }
  } else if (scope === 'all') {
    await localGit(record.workspacePath, ['add', '-A', '--', '.'], options)
    tree = (await localGit(root, ['write-tree'], options)).trim()
  }
  const select = (kind: PublishScope, selectedTree: string): PublishSelection => ({
    scope: kind,
    token: createHash('sha256')
      .update(
        JSON.stringify([
          record.id,
          record.identity,
          record.sessionId,
          record.repositoryId,
          record.branch,
          head,
          base,
          kind,
          selectedTree,
        ]),
      )
      .digest('hex'),
  })
  const files = await diffFiles(root, headTree, tree, options)
  const preview: PublishPreview = {
    selection: select(scope, tree),
    head,
    files: files.slice(0, 30),
    fileCount: files.length,
    savedCount: status.ahead,
    draftCount: 0,
    ...(status.ahead > 0 && scope !== 'saved' ? { savedSelection: select('saved', headTree) } : {}),
  }

  return { preview, tree, headTree, files, base }
}

function diffFiles(
  root: string,
  from: string,
  to: string,
  options: GitOptions,
  paths: string[] = [],
) {
  return from === to
    ? Promise.resolve([])
    : localGitPaths(
        root,
        [
          'diff-tree',
          '--no-commit-id',
          '--no-renames',
          '--name-only',
          '-r',
          '-z',
          from,
          to,
          '--',
          ...paths,
        ],
        options,
      )
}

export async function previewSelection(
  record: StoredWorktree,
  readStatus: ReadStatus,
  signal?: AbortSignal,
): Promise<PublishPreview> {
  const locations = await publicationPaths(record.worktreeRoot, signal)

  return withSnapshot(locations, signal, async (options) => {
    const { preview } = await inspectSelection(record, readStatus, options)
    const entries = await localGitPaths(
      record.worktreeRoot,
      ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'],
      options,
    )
    const draftCount = entries.filter((entry) => entry[1] !== ' ').length

    return { ...preview, draftCount }
  })
}

type CommitOptions = {
  record: StoredWorktree
  readStatus: ReadStatus
  guard: () => void
  selection: PublishSelection
  message: string
  identity: () => Promise<Record<string, string>>
  signoff: () => Promise<boolean>
  signal?: AbortSignal
}

export async function commitSelection({
  record,
  readStatus,
  guard,
  selection,
  message,
  identity,
  signoff,
  signal,
}: CommitOptions): Promise<string | null> {
  const root = record.worktreeRoot
  const locations = await publicationPaths(root, signal)
  const lockPath = `${locations.index}.lock`
  const lock = await open(lockPath, 'wx', 0o600).catch(() => {
    throw selectionChanged()
  })
  let installed = false

  try {
    return await withSnapshot(locations, signal, async (options) => {
      const { preview, tree, headTree, files, base } = await inspectSelection(
        record,
        readStatus,
        options,
        selection.scope,
      )

      if (preview.selection.token !== selection.token) throw selectionChanged()
      if (tree === headTree) return null
      const blocked = blockedSecretPaths(files)

      if (blocked.length)
        throw new GithubGitError('secret-files', 'Some files look like secrets', blocked)

      const author = await identity()
      const trailer = `Signed-off-by: ${author.GIT_COMMITTER_NAME} <${author.GIT_COMMITTER_EMAIL}>`
      const body =
        (await signoff()) && !message.split(/\r?\n/).includes(trailer)
          ? `${message}\n\n${trailer}`
          : message
      const sha = (
        await localGit(root, ['commit-tree', tree, '-p', preview.head, '-m', body], {
          signal,
          env: { ...options.env, ...author },
        })
      ).trim()
      const all = selection.scope === 'all'

      if (all) {
        await withSnapshot(locations, signal, async (latestOptions) => {
          const { preview: latest } = await inspectSelection(
            record,
            readStatus,
            latestOptions,
            'all',
          )

          if (latest.selection.token !== selection.token) throw selectionChanged()
        })
        await lock.writeFile(await readFile(options.env.GIT_INDEX_FILE))
        await lock.close()
      }
      if (
        (await readStatus()).head !== preview.head ||
        (await commitOf(root, `refs/heads/${record.baseBranch}`)) !== base
      )
        throw selectionChanged()

      await installObjects(options.env.GIT_OBJECT_DIRECTORY, locations.objects)
      const ref = `refs/heads/${record.branch}`

      await mutateGit(
        root,
        ['update-ref', '--no-deref', '-m', 'commit: save selected changes', ref, sha, preview.head],
        () => {
          guard()
          if (signal?.aborted) throw new GithubGitError('cancelled', 'Cancelled')
        },
      )
      if (all) {
        try {
          await rename(lockPath, locations.index)
          installed = true
        } catch (error) {
          await mutateGit(root, ['update-ref', '--no-deref', ref, preview.head, sha], () => {})
          throw error
        }
      }

      return sha
    })
  } finally {
    await lock.close()
    if (!installed) await rm(lockPath, { force: true })
  }
}
