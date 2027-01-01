// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import { digest, GIT_NULL, gitMarker, sanitizedGitEnv } from '../project-memory/sources-git.ts'

import { oidPattern } from './paths.ts'

const execute = promisify(execFile)

const lineEndingArgs = new Map<string, Promise<string[]>>()

/**
 * The line endings the person's own Git writes in this folder. Git for Windows installs with CRLF:
 * read without it, every line of a file their Git wrote looks changed.
 */
function lineEndings(root: string) {
  let known = lineEndingArgs.get(root)

  if (!known) {
    const env = sanitizedGitEnv() as NodeJS.ProcessEnv

    delete env.GIT_CONFIG_GLOBAL
    delete env.GIT_CONFIG_NOSYSTEM
    known = execute('git', ['-C', root, 'config', '--get-regexp', '^core\\.(autocrlf|eol)$'], {
      env,
      shell: false,
      windowsHide: true,
      timeout: 3000,
      maxBuffer: 4096,
    }).then(
      ({ stdout }) =>
        [...stdout.matchAll(/^(core\.(?:autocrlf|eol)) (true|false|input|lf|crlf|native)\r?$/gmu)]
          // Several files may set it, and the last one wins, here as in Git.
          .flatMap(([, key, value]) => ['-c', `${key}=${value}`]),
      () => [],
    )
    lineEndingArgs.set(root, known)
  }

  return known
}

export async function gitArgs(root: string, args: string[]) {
  return [
    ...(await lineEndings(root)),
    // Files of an isolated copy pass the 260 characters Windows allows by default.
    '-c',
    'core.longpaths=true',
    '-c',
    'core.fsmonitor=false',
    '-c',
    `core.hooksPath=${GIT_NULL}`,
    '-c',
    'core.untrackedCache=false',
    '-c',
    'core.pager=',
    '-c',
    'submodule.recurse=false',
    '-c',
    'maintenance.auto=false',
    '-c',
    'gc.auto=0',
    '-c',
    'commit.gpgSign=false',
    '-c',
    'merge.verifySignatures=false',
    '-c',
    'tag.gpgSign=false',
    '-c',
    'rerere.enabled=false',
    '-c',
    'notes.rewrite.rebase=false',
    '-C',
    root,
    ...args,
  ]
}

const gitEnv = (identity: NodeJS.ProcessEnv = {}) => ({
  ...sanitizedGitEnv(),
  ...identity,
  GIT_EDITOR: 'true',
  GIT_SEQUENCE_EDITOR: 'true',
})

async function run(
  root: string,
  args: string[],
  timeout: number,
  identity: NodeJS.ProcessEnv = {},
  maxBuffer = 2 * 1024 * 1024,
) {
  const { stdout } = await execute('git', await gitArgs(root, args), {
    timeout,
    maxBuffer,
    windowsHide: true,
    shell: false,
    env: gitEnv(identity),
  })

  return stdout
}

export async function* gitStatusRecords(root: string, detailed = false) {
  await verifyGitConfig(root)
  const child = spawn(
    // Match the existing Git executor. PATH comes from Electron, and the project is passed via -C.
    // eslint-disable-next-line sonarjs/no-os-command-from-path
    'git',
    await gitArgs(root, [
      'status',
      '--porcelain=v2',
      '-z',
      '--branch',
      '--ignore-submodules=none',
      detailed ? '--untracked-files=all' : '--untracked-files=normal',
      detailed ? '--ignored=traditional' : '--ignored=matching',
    ]),
    {
      env: gitEnv(),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 60_000,
      killSignal: 'SIGKILL',
    },
  )
  const finished = once(child, 'close').then(
    ([code]) => code === 0,
    () => false,
  )
  let pending = ''

  try {
    for await (const chunk of child.stdout.setEncoding('utf8') as AsyncIterable<string>) {
      const records = (pending + chunk).split('\0')

      pending = records.pop() ?? ''
      if (pending.length > 65_536) throw new Error('Invalid Git status record')
      yield* records
    }
    if (pending || !(await finished)) throw new Error('Could not read worktree status')
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill()
  }
}

type ReadOperation =
  | 'worktree'
  | 'rev-parse'
  | 'status'
  | 'rev-list'
  | 'config'
  | 'check-ref-format'
  | 'cat-file'
  | 'diff'
  | 'merge-base'
  | 'ls-files'
export const inspectGit = (root: string, operation: ReadOperation, ...args: string[]) =>
  run(root, [operation, ...args], 5000)
export const inspectGitLarge = (root: string, operation: ReadOperation, ...args: string[]) =>
  run(root, [operation, ...args], 20_000, {}, 8 * 1024 * 1024)

export async function verifyGitConfig(root: string) {
  const config = await inspectGit(root, 'config', '--null', '--list', '--includes')
  const entries = new Map<string, string>()

  for (const entry of config.split('\0')) {
    if (!entry) continue
    const separator = entry.indexOf('\n')
    const key = (separator < 0 ? entry : entry.slice(0, separator)).toLowerCase()

    if (
      /^(?:filter\.|merge\..*\.driver$|core\.worktree$|core\.attributesfile$|core\.sshcommand$|core\.alternaterefscommand$|gpg(?:\..+)?\.program$|gpg\.ssh\.defaultkeycommand$)/.test(
        key,
      )
    )
      throw new Error('Git repository defines external filters, drivers or paths')
    entries.set(key, separator < 0 ? '' : entry.slice(separator + 1))
  }

  return entries
}

/** One value from the user's own Git configuration, or undefined when unset or unsafe. */
export async function globalGitConfig(key: string) {
  const env = sanitizedGitEnv() as NodeJS.ProcessEnv

  delete env.GIT_CONFIG_GLOBAL
  const result = await execute('git', ['config', '--global', '--no-includes', '--get', key], {
    env,
    shell: false,
    windowsHide: true,
    timeout: 3000,
    maxBuffer: 4096,
  }).catch(() => null)
  const value = result?.stdout.trim()

  return value && !/[\r\n\0]/.test(value) ? value : undefined
}

// Read only identity data from the user's Git configuration. Checkout and
// rebase still run with isolated config, no executable filters or hooks.
async function committerIdentity(local: Map<string, string>) {
  const identity: NodeJS.ProcessEnv = {}

  for (const [key, variable] of [
    ['user.name', 'GIT_COMMITTER_NAME'],
    ['user.email', 'GIT_COMMITTER_EMAIL'],
  ] as const) {
    if (local.has(key)) continue
    const value = await globalGitConfig(key)

    if (value) identity[variable] = value
  }

  return identity
}

export async function mutateGit(
  root: string,
  args: string[],
  guard: () => void,
  env: NodeJS.ProcessEnv = {},
) {
  const config = await verifyGitConfig(root)
  const identity = args[0] === 'rebase' ? await committerIdentity(config) : env

  guard()

  return run(root, args, 120_000, identity)
}

export function parseWorktrees(output: string) {
  return output.split('\0\0').flatMap((record) => {
    const [directory = '', ...fields] = record.split('\0')

    if (!directory.startsWith('worktree ')) return []
    const head = fields.find((field) => field.startsWith('HEAD '))?.slice(5)

    return [
      {
        root: path.normalize(directory.slice(9)),
        branch: fields.find((field) => field.startsWith('branch refs/heads/'))?.slice(18) ?? null,
        head: head && oidPattern.test(head) && !/^0+$/.test(head) ? head : null,
        locked: fields.some((field) => field === 'locked' || field.startsWith('locked ')),
      },
    ]
  })
}

export async function registeredWorktrees(root: string) {
  return parseWorktrees(await inspectGit(root, 'worktree', 'list', '--porcelain', '-z'))
}

export async function repository(folder: string) {
  let top = folder

  for (;;) {
    const marker = await gitMarker(top)

    if (marker?.isDirectory() || marker?.isFile()) break
    if (marker) throw new Error('Unexpected Git marker')
    const parent = path.dirname(top)

    if (top === parent) return null
    top = parent
  }
  const reported = (await inspectGit(top, 'rev-parse', '--show-toplevel')).trimEnd()

  if ((await realpath(reported)) !== top) throw new Error('Unexpected Git checkout')
  const common = await realpath(
    (await inspectGit(top, 'rev-parse', '--path-format=absolute', '--git-common-dir')).trimEnd(),
  )
  // git uses forward slashes even on Windows, where fs.realpath supplies native separators.
  const current = (await registeredWorktrees(top)).find((entry) => entry.root === top)

  if (!current) throw new Error('Unregistered project checkout')
  const relative = path.relative(top, folder)

  return {
    ...current,
    common,
    relative,
    repositoryId: digest(common),
    projectKey: digest(`git\0${common}\0${relative}`),
  }
}

export async function commitOf(root: string, ref: string): Promise<string | null> {
  const oid = (
    await inspectGit(root, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).catch(
      () => '',
    )
  ).trim()

  return oidPattern.test(oid) ? oid : null
}
