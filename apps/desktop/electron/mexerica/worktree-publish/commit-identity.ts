// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import { sanitizedGitEnv } from '../../project-memory/sources-git.ts'
import { verifyGitConfig } from '../../project-workspaces/git.ts'

import type { GithubToken } from '../github-git/account.ts'

const execute = promisify(execFile)

async function globalIdentity() {
  const env = sanitizedGitEnv() as NodeJS.ProcessEnv

  delete env.GIT_CONFIG_GLOBAL
  const read = async (key: string) => {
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

  return { name: await read('user.name'), email: await read('user.email') }
}

export async function commitIdentity(
  root: string,
  coAuthor: () => Promise<GithubToken['commitCoAuthor']>,
) {
  const config = await verifyGitConfig(root)
  const local = { name: config.get('user.name'), email: config.get('user.email') }
  const global: { name?: string; email?: string } =
    !local.name || !local.email ? await globalIdentity() : {}
  let name = local.name ?? global.name
  let email = local.email ?? global.email

  if (!name || !email) {
    const fallback = await coAuthor()

    name ??= fallback?.name
    email ??= fallback?.email
  }
  if (!name || !email || /[\r\n\0]/.test(name) || /[\r\n\0]/.test(email))
    throw new Error('Git author identity is unavailable')

  return {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
  }
}

export async function needsSignoff(root: string) {
  const read = (name: string) => readFile(path.join(root, name), 'utf8').catch(() => null)
  const contributing = await read('CONTRIBUTING.md')

  return (
    (await read('DCO')) !== null ||
    (await read('DCO.md')) !== null ||
    (contributing !== null && /Signed-off-by/i.test(contributing))
  )
}
