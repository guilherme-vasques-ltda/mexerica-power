// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/no-os-command-from-path -- Runs real git and the setup script against fixture-owned CLI shims. */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

const setup = join(import.meta.dir, 'skills/github/scripts/setup-credentials.sh')

test('github setup-credentials stores downscoped team installation tokens, purges personal tokens, and leaves Git authors untouched (MEP-900)', () => {
  const root = mkdtempSync(join(tmpdir(), 'github-identity-'))
  const bin = join(root, 'bin')
  const repo = join(root, 'repo')
  const other = join(root, 'other')
  const ghDir = join(root, 'gh')
  const ghCalls = join(root, 'gh-calls')
  const globalConfig = join(root, 'gitconfig')
  const env = {
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    HOME: root,
    GH_CONFIG_DIR: ghDir,
    GH_CALLS: ghCalls,
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    NUPHOS_TOKEN: 'fixture',
    NUPHOS_BACKEND_URL: 'https://fixture.invalid',
  }
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-C', cwd, ...args], { env, encoding: 'utf8', stdio: 'pipe' }).trim()

  try {
    mkdirSync(bin)
    mkdirSync(repo)
    mkdirSync(other)
    mkdirSync(ghDir)
    writeFileSync(
      join(bin, 'curl'),
      `#!/usr/bin/env bash
printf '%s' '{"token":"ghs_downscoped_team","expiresAt":"2099-01-01T00:00:00Z","accountLogin":"acme","actor":{"kind":"team"},"downscoped":true,"permissions":{"contents":"write","issues":"read","pull_requests":"read"},"commitCoAuthor":{"name":"Human","email":"human@example.invalid"}}'
`,
      { mode: 0o755 },
    )
    writeFileSync(
      join(bin, 'gh'),
      `#!/usr/bin/env bash
if [ "$1" = "--version" ]; then echo "gh version 2.50.0"; exit 0; fi
echo "$*" >> "$GH_CALLS"
`,
      { mode: 0o755 },
    )
    writeFileSync(
      join(ghDir, 'hosts.yml'),
      'ghe.example:\n    oauth_token: keep-other-host\ngithub.com:\n    oauth_token: old-token\n',
    )
    writeFileSync(globalConfig, '[user]\n\tname = Human\n\temail = human@example.invalid\n')
    const original = readFileSync(globalConfig, 'utf8')

    git(repo, 'init')
    git(other, 'init')

    // 1. Team installation flow: writes downscoped token to hosts.yml, runs gh auth setup-git, prints Co-authored-by, preserves other hosts & Git authors.
    const teamResult = spawnSync('bash', [setup, '0123456789abcdef01234567', '123', '--for-commit'], {
      env,
      encoding: 'utf8',
      stdio: 'pipe',
    })

    expect(teamResult.status).toBe(0)
    expect(teamResult.stdout).toContain('Co-authored-by: Human <human@example.invalid>')
    expect(teamResult.stdout).toContain('contents=write, issues=read, pull_requests=read')
    const afterTeamHosts = readFileSync(join(ghDir, 'hosts.yml'), 'utf8')

    expect(afterTeamHosts).toContain('keep-other-host')
    expect(afterTeamHosts).toContain('ghs_downscoped_team')
    expect(afterTeamHosts).toContain('x-access-token')
    expect(afterTeamHosts).not.toContain('old-token')
    expect(readFileSync(ghCalls, 'utf8')).toContain('auth setup-git --hostname github.com')
    expect(git(repo, 'config', 'user.email')).toBe('human@example.invalid')
    expect(git(other, 'config', 'user.email')).toBe('human@example.invalid')
    expect(readFileSync(globalConfig, 'utf8')).toBe(original)

    // 2. Personal flow: exits non-zero, purges github.com entry without touching other hosts, and directs to server-side proxies.
    const personalResult = spawnSync(
      'bash',
      [setup, '0123456789abcdef01234567', 'personal', '--for-commit'],
      { env, encoding: 'utf8', stdio: 'pipe' },
    )

    expect(personalResult.status).not.toBe(0)
    expect(personalResult.stderr).toContain('personal-credentials/github/read')
    expect(personalResult.stderr).toContain('personal-credentials/github/write')
    const afterPersonalHosts = readFileSync(join(ghDir, 'hosts.yml'), 'utf8')

    expect(afterPersonalHosts).toContain('keep-other-host')
    expect(afterPersonalHosts).not.toContain('ghs_downscoped_team')
    expect(afterPersonalHosts).not.toContain('old-token')
    expect(git(repo, 'config', 'user.email')).toBe('human@example.invalid')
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
