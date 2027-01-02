import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { sanitizedGitEnv } from '../../project-memory/sources-git.ts'
import { gitArgs, verifyGitConfig } from '../../project-workspaces/git.ts'

const execute = promisify(execFile)

const exitedWith1 = (error: unknown) => (error as { code?: unknown }).code === 1

// The person's own ignore file. Unlike `globalGitConfig`, a failed read throws instead of passing
// for "unset", and included files count.
async function userExcludesFile() {
  const env = sanitizedGitEnv() as NodeJS.ProcessEnv

  delete env.GIT_CONFIG_GLOBAL
  const args = ['config', '--global', '--includes', '--type=path', '--get', 'core.excludesFile']

  try {
    const { stdout } = await execute('git', args, { env, windowsHide: true, timeout: 3000 })

    return stdout.replace(/\r?\n$/, '') || null
  } catch (error) {
    if (exitedWith1(error)) return null
    throw error
  }
}

/** Which of these paths the person's Git ignores, tracked or not. A Git failure throws. */
export async function ignoredPaths(root: string, paths: string[]) {
  const local = await verifyGitConfig(root)
  // As in Git itself, the repository's own ignore file wins over the person's.
  const own = local.has('core.excludesfile') ? null : await userExcludesFile()
  const args = await gitArgs(root, ['check-ignore', '--no-index', '--stdin', '-z'])

  if (own) args.unshift('-c', `core.excludesFile=${own}`)
  const check = execute('git', args, {
    env: sanitizedGitEnv(),
    windowsHide: true,
    timeout: 20_000,
    maxBuffer: 8 * 1024 * 1024,
  })

  check.child.stdin?.on('error', () => {})
  // `./` keeps a name that starts with a colon from reading as a pathspec.
  check.child.stdin?.end(paths.map((name) => `./${name}\0`).join(''))
  const output = await check.then(
    ({ stdout }) => stdout,
    (error: unknown) => {
      if (exitedWith1(error)) return ''
      throw error
    },
  )

  return new Set(output.split('\0').flatMap((name) => (name ? [name.slice(2)] : [])))
}
