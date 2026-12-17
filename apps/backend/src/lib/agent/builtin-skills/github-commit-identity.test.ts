// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/no-os-command-from-path -- Runs real git and the setup script against fixture-owned CLI shims. */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

const setup = join(import.meta.dir, 'skills/github/scripts/setup-credentials.sh')

test('github setup-credentials purges persisted tokens without changing Git authors and directs callers to server-side proxy (MEP-900)', () => {
  const root = mkdtempSync(join(tmpdir(), 'github-identity-'))
  const repo = join(root, 'repo')
  const other = join(root, 'other')
  const ghDir = join(root, 'gh')
  const globalConfig = join(root, 'gitconfig')
  const env = {
    PATH: process.env.PATH ?? '',
    HOME: root,
    GH_CONFIG_DIR: ghDir,
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    NUPHOS_TOKEN: 'fixture',
    NUPHOS_BACKEND_URL: 'https://fixture.invalid',
  }
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-C', cwd, ...args], { env, encoding: 'utf8', stdio: 'pipe' }).trim()

  try {
    mkdirSync(repo)
    mkdirSync(other)
    mkdirSync(ghDir)
    writeFileSync(join(ghDir, 'hosts.yml'), 'github.com:\n    oauth_token: old-token\n')
    writeFileSync(globalConfig, '[user]\n\tname = Human\n\temail = human@example.invalid\n')
    const original = readFileSync(globalConfig, 'utf8')

    git(repo, 'init')
    git(other, 'init')
    const result = spawnSync('bash', [setup, '0123456789abcdef01234567', '123', '--for-commit'], {
      env,
      encoding: 'utf8',
      stdio: 'pipe',
    })

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('personal-credentials/github/write')
    expect(readFileSync(join(ghDir, 'hosts.yml'), 'utf8')).not.toContain('old-token')
    expect(git(repo, 'config', 'user.email')).toBe('human@example.invalid')
    expect(git(other, 'config', 'user.email')).toBe('human@example.invalid')
    expect(readFileSync(globalConfig, 'utf8')).toBe(original)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('commit sign-off reports the author GitHub records and deletes its probe branch', () => {
  const root = mkdtempSync(join(tmpdir(), 'github-signoff-'))
  const bin = join(root, 'bin')
  const calls = join(root, 'calls')
  const signoff = join(import.meta.dir, 'skills/github/scripts/commit-signoff.sh')
  const run = (author: string) =>
    execFileSync('bash', [signoff, 'octo/repo'], {
      env: { PATH: `${bin}:${process.env.PATH ?? ''}`, HOME: root, CALLS: calls, AUTHOR: author },
      encoding: 'utf8',
      stdio: 'pipe',
    })

  try {
    mkdirSync(bin)
    writeFileSync(
      join(bin, 'gh'),
      `#!/usr/bin/env bash
echo "$*" >> "$CALLS"
case "$*" in
  "api repos/octo/repo --jq .default_branch") echo main ;;
  "api repos/octo/repo/git/ref/heads/main --jq .object.sha") echo abc123 ;;
  "api graphql"*) grep -q '"expectedHeadOid": "abc123"' && printf '%s\\n' "$AUTHOR" ;;
esac
`,
      { mode: 0o755 },
    )

    expect(run('Octo Cat <octo@example.invalid>')).toBe(
      'Signed-off-by: Octo Cat <octo@example.invalid>\n',
    )
    const log = readFileSync(calls, 'utf8').trim().split('\n')
    const probe = /refs\/heads\/(nuphos\/signoff-probe-\S+)/.exec(log[2] ?? '')?.[1]
    expect(probe).toBeDefined()
    expect(log.at(-1)).toBe(`api -X DELETE repos/octo/repo/git/refs/heads/${probe}`)

    writeFileSync(calls, '')
    expect(() => run('Octo Cat <>')).toThrow()
    expect(readFileSync(calls, 'utf8').trim().split('\n').at(-1)).toStartWith('api -X DELETE')
    expect(() => run('Octo <Cat> <octo@example.invalid>')).toThrow()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
