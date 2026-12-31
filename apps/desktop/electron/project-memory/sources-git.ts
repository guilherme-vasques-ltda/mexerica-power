// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** Git maps it on every system. Node's own name for it on Windows, `\\.\nul`, is refused by Git. */
export const GIT_NULL = '/dev/null'

export function digest(data: string | Buffer) {
  return createHash('sha256').update(data).digest('hex')
}

export function sanitizedGitEnv() {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')),
    ),
    GIT_OPTIONAL_LOCKS: '0',
    GIT_CONFIG_GLOBAL: GIT_NULL,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: '',
  }
}

// Git is only used for metadata and the index. Never invoke diff, checkout,
// textconv or filters on a repository supplied by a project.
async function git(root: string, ...args: string[]) {
  const { stdout } = await run(
    'git',
    ['-c', 'core.fsmonitor=false', '-c', `core.hooksPath=${GIT_NULL}`, '-C', root, ...args],
    {
      windowsHide: true,
      timeout: 3000,
      maxBuffer: 512 * 1024,
      env: sanitizedGitEnv(),
    },
  )

  return stdout
}

export async function gitMarker(dir: string) {
  return lstat(path.join(dir, '.git')).catch((error: unknown) => {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error

    return null
  })
}

async function repositoryRoot(folder: string) {
  for (let dir = folder; ; dir = path.dirname(dir)) {
    const marker = await gitMarker(dir)

    if (marker?.isDirectory() || marker?.isFile()) return dir
    if (marker) throw new Error('Unsupported Git marker')
    if (path.dirname(dir) === dir) return null
  }
}

// Require a registered worktree to avoid treating an arbitrary .git pointer as
// an existing project's identity. A subfolder keeps its own scope in a monorepo.
function currentWorktree(list: string, top: string) {
  for (const entry of list.split('\0\0')) {
    const [worktree = '', ...fields] = entry.split('\0')

    if (!worktree.startsWith('worktree ') || path.resolve(worktree.slice(9)) !== top) continue
    const branch = fields.find((line) => line.startsWith('branch refs/heads/'))?.slice(18)
    const head = fields.find((line) => line.startsWith('HEAD '))?.slice(5)

    return { branch: branch ?? null, head: head && !/^0+$/.test(head) ? head : null }
  }
  throw new Error('Unregistered project worktree')
}

async function trackedFiles(root: string) {
  const raw = await git(
    root,
    'ls-files',
    '--stage',
    '-z',
    '--',
    ':(icase)README.md',
    ':(icase)AGENTS.md',
    ':(icase)CLAUDE.md',
    'package.json',
    ':(glob,icase)docs/**/*.md',
  )
  const tracked: string[] = []

  for (const item of raw.split('\0')) {
    // Regular files only. Skip symlinks, submodules and conflicted paths.
    const [header = '', file, ...extra] = item.split('\t')

    if (file && extra.length === 0 && /^100(?:644|755) [0-9a-f]{40,64} 0$/u.test(header))
      tracked.push(file)
  }

  return tracked
}

export async function projectMetadata(root: string) {
  const top = await repositoryRoot(root)

  if (!top)
    return { repositoryId: digest(`folder\0${root}`), branch: null, head: null, tracked: null }

  // Never downgrade a broken Git index to an unrestricted directory scan.
  const list = await git(root, 'worktree', 'list', '--porcelain', '-z')
  const current = currentWorktree(list, top)
  const common = await git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  const repositoryId = digest(`git\0${path.resolve(common.trimEnd())}\0${path.relative(top, root)}`)

  return { repositoryId, ...current, tracked: await trackedFiles(root) }
}

// Only query object IDs for the bounded selection, including in repositories
// with very large docs/assets trees. Use the captured commit, never a moving ref.
export async function committedBlobs(root: string, head: string | null, files: string[]) {
  const blobs = new Map<string, string>()

  if (!head || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head) || !files.length) return blobs

  // Keep the command line comfortably below the Windows limit.
  const paths = files.filter((file) => file.length <= 192)

  if (!paths.length) return blobs
  const listing = await git(root, '--literal-pathspecs', 'ls-tree', '-z', head, '--', ...paths)

  for (const entry of listing.split('\0')) {
    const [header = '', file, ...extra] = entry.split('\t')
    const fields = /^100(?:644|755) blob ([a-f0-9]{40,64})$/u.exec(header)

    if (file && extra.length === 0 && fields?.[1]) blobs.set(file, fields[1])
  }

  return blobs
}

export function matchesBlob(data: Buffer, oid?: string) {
  if (!oid) return false
  // The hash algorithm belongs to the repository's existing object format.
  const object = createHash(oid.length === 64 ? 'sha256' : 'sha1')
    .update(`blob ${String(data.length)}\0`)
    .update(data)
    .digest('hex')

  return object === oid
}
