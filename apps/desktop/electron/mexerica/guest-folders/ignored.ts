import { execFile } from 'node:child_process'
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

/**
 * Which of these paths Git ignores, tracked or not, in any of these checkouts: a setting may hold
 * in only one of them, and a rule removed in one may remain in another. A Git failure throws.
 */
export async function ignoredPaths(roots: string[], paths: string[]) {
  const ignored = new Set<string>()
  // `./` keeps a name that starts with a colon from reading as a pathspec.
  const input = paths.map((name) => `./${name}\0`).join('')

  for (const root of roots) {
    await verifyGitConfig(root)
    const output = await personalGit(
      root,
      ['check-ignore', '--no-index', '--stdin', '-z'],
      input,
    ).catch((error: unknown) => {
      // Exit 1: none of them is ignored.
      if ((error as { code?: unknown }).code === 1) return ''
      throw error
    })

    for (const name of output.split('\0')) if (name) ignored.add(name.slice(2))
  }

  return ignored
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
