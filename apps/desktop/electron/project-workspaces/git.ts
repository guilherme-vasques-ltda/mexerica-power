// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { devNull } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import { digest, gitMarker, sanitizedGitEnv } from '../project-memory/sources-git.ts'

import { oidPattern } from './paths.ts'

const execute = promisify(execFile)

async function run(
  root: string,
  args: string[],
  timeout: number,
  identity: NodeJS.ProcessEnv = {},
) {
  const { stdout } = await execute(
    'git',
    [
      '-c',
      'core.fsmonitor=false',
      '-c',
      `core.hooksPath=${devNull}`,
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
      'rerere.enabled=false',
      '-c',
      'notes.rewrite.rebase=false',

      '-C',
      root,
      ...args,
    ],
    {
      timeout,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
      shell: false,
      env: { ...sanitizedGitEnv(), ...identity, GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' },
    },
  )

  return stdout
}

type ReadOperation =
  'worktree' | 'rev-parse' | 'status' | 'rev-list' | 'config' | 'check-ref-format' | 'cat-file'
export const inspectGit = (root: string, operation: ReadOperation, ...args: string[]) =>
  run(root, [operation, ...args], 5000)

export async function verifyGitConfig(root: string) {
  const config = await inspectGit(root, 'config', '--null', '--list', '--includes')
  const entries = new Map<string, string>()

  for (const entry of config.split('\0')) {
    if (!entry) continue
    const separator = entry.indexOf('\n')
    const key = (separator < 0 ? entry : entry.slice(0, separator)).toLowerCase()

    if (
      /^(?:filter\.|merge\..*\.driver$|core\.worktree$|core\.attributesfile$|core\.sshcommand$|core\.alternaterefscommand$)/.test(
        key,
      )
    )
      throw new Error('Git repository defines external filters, drivers or paths')
    entries.set(key, separator < 0 ? '' : entry.slice(separator + 1))
  }

  return entries
}

// Read only identity data from the user's Git configuration. Checkout and
// rebase still run with isolated config, no executable filters or hooks.
async function committerIdentity(local: Map<string, string>) {
  const identity: NodeJS.ProcessEnv = {}
  const env = sanitizedGitEnv() as NodeJS.ProcessEnv

  delete env.GIT_CONFIG_GLOBAL
  for (const [key, variable] of [
    ['user.name', 'GIT_COMMITTER_NAME'],
    ['user.email', 'GIT_COMMITTER_EMAIL'],
  ]) {
    if (local.has(key)) continue
    const result = await execute('git', ['config', '--global', '--no-includes', '--get', key], {
      env,
      shell: false,
      windowsHide: true,
      timeout: 3000,
      maxBuffer: 4096,
    }).catch(() => null)
    const value = result?.stdout.trim()

    if (value && !/[\r\n\0]/.test(value)) identity[variable] = value
  }

  return identity
}

export async function mutateGit(root: string, args: string[], guard: () => void) {
  const config = await verifyGitConfig(root)
  const identity = args[0] === 'rebase' ? await committerIdentity(config) : {}

  guard()

  return run(root, args, 120_000, identity)
}

export function parseWorktrees(output: string) {
  return output.split('\0\0').flatMap((record) => {
    const [directory, ...fields] = record.split('\0')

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
