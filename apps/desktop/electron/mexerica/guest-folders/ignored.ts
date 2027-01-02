import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import { sanitizedGitEnv } from '../../project-memory/sources-git.ts'
import { gitArgs, verifyGitConfig } from '../../project-workspaces/git.ts'

const execute = promisify(execFile)

/** The person's Git with all its configuration: includes, conditions and their ignore file. */
function personalEnv() {
  const env = sanitizedGitEnv() as NodeJS.ProcessEnv

  delete env.GIT_CONFIG_GLOBAL
  delete env.GIT_CONFIG_NOSYSTEM
  for (const [key, value] of Object.entries(process.env))
    if (key.toUpperCase().startsWith('GIT_CONFIG')) env[key] = value

  return env
}

async function personalGit(root: string, args: string[], input?: string) {
  const command = execute('git', await gitArgs(root, args), {
    env: personalEnv(),
    windowsHide: true,
    timeout: 20_000,
    maxBuffer: 8 * 1024 * 1024,
  })

  command.child.stdin?.on('error', () => {})
  command.child.stdin?.end(input)

  return (await command).stdout
}

async function checkIgnore(root: string, options: string[], paths: string[]) {
  // `./` keeps a name that starts with a colon from reading as a pathspec.
  const input = paths.map((name) => `./${name}\0`).join('')
  const args = [...options, 'check-ignore', '--no-index', '--stdin', '-z']
  const output = await personalGit(root, args, input).catch((error: unknown) => {
    // Exit 1: none of them is ignored.
    if ((error as { code?: unknown }).code === 1) return ''
    throw error
  })

  return output.split('\0').flatMap((name) => (name ? [name.slice(2)] : []))
}

/**
 * Which of these paths Git ignores, tracked or not, in any of these checkouts: a setting may hold
 * in only one of them, and a rule removed in one may remain in another. A Git failure throws.
 */
export async function ignoredPaths(roots: string[], paths: string[]) {
  const ignored = new Set<string>()

  for (const root of roots) {
    await verifyGitConfig(root)
    for (const name of await checkIgnore(root, [], paths)) ignored.add(name)
  }

  return ignored
}

/** The same question under the ignore files of another moment, written to a folder of their own. */
export async function ignoredByRules(
  gitDir: string,
  files: { path: string; content: Buffer }[],
  paths: string[],
) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'mexerica-guest-rules-'))

  try {
    for (const file of files) {
      const target = path.join(folder, file.path)

      if (file.path.split('/').includes('..')) throw new Error('Unreadable file name')
      await mkdir(path.dirname(target), { recursive: true })
      // Two sides of a conflict hold together.
      await writeFile(target, Buffer.concat([file.content, Buffer.from('\n')]), { flag: 'a' })
    }

    // The repository stays the real one, so the person's settings hold as they do in it.
    return await checkIgnore(folder, [`--git-dir=${gitDir}`, `--work-tree=${folder}`], paths)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** Ignored files on disk that Git never tracked. Ignored folders are not entered. */
export async function ignoredFiles(root: string) {
  const output = await personalGit(root, [
    'ls-files',
    '--others',
    '--ignored',
    '--exclude-standard',
    '--directory',
    '-z',
  ])

  return output.split('\0').filter((name) => name && !name.endsWith('/'))
}
