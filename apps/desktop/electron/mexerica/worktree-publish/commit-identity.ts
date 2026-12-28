// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { globalGitConfig, verifyGitConfig } from '../../project-workspaces/git.ts'

import type { GithubToken } from '../github-git/account.ts'

async function globalIdentity() {
  return { name: await globalGitConfig('user.name'), email: await globalGitConfig('user.email') }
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
