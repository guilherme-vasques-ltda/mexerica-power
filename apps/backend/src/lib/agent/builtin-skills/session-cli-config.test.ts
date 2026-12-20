// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/no-os-command-from-path -- Exercises shell scripts with a test-owned PATH and fake credential tools. */
/* eslint-disable sonarjs/no-hardcoded-passwords -- Synthetic credential fixture; no real secrets or cloud requests. */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

const skills = join(import.meta.dir, 'skills')
const team = '0123456789abcdef01234567'

test('credential setup respects session config paths and never uses the shared GitHub keychain', () => {
  const root = mkdtempSync(join(tmpdir(), 'nuphos-skill-isolation-'))
  const bin = join(root, 'bin')

  mkdirSync(bin)
  // No network or real credentials: produce the exact credential response shape.
  writeFileSync(
    join(bin, 'curl'),
    `#!/usr/bin/env python3
import json, os, sys
account = os.environ['TEST_ACCOUNT']
payload = json.dumps(dict(accessToken='gcp-' + account, projectId='project-' + account,
    serviceAccountEmail=account + '@example.invalid', expiresAt='2099-01-01T00:00:00Z',
    token='github-' + account, accountLogin=account))
if '-o' in sys.argv:
    open(sys.argv[sys.argv.index('-o') + 1], 'w').write(payload)
    print('200', end='')
else:
    print(payload)
`,
    { mode: 0o755 },
  )
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env python3
import os, sys
from pathlib import Path
if sys.argv[1:] == ['--version']:
    print('gh version 0.0.0')
    sys.exit()
config = Path(os.environ['GH_CONFIG_DIR'])
if sys.argv[1:3] == ['auth', 'setup-git']:
    Path(os.environ.get('GIT_CONFIG_GLOBAL', os.environ['HOME'] + '/.gitconfig')).write_text('session-helper-' + os.environ['TEST_ACCOUNT'])
else:
    raise AssertionError(sys.argv)
`,
    { mode: 0o755 },
  )
  const environment = (id: string) => {
    const home = join(root, id)

    mkdirSync(home)

    return {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      HOME: home,
      NUPHOS_SESSION_HOME: home,
      NUPHOS_SESSION_ID: id,
      NUPHOS_TOKEN: 'synthetic',
      NUPHOS_BACKEND_URL: 'https://backend.invalid',
      CLOUDSDK_CONFIG: join(home, 'custom-gcloud'),
      GH_CONFIG_DIR: join(home, 'custom-gh'),
      GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
      TEST_ACCOUNT: id,
    }
  }

  try {
    const a = environment('a')
    const b = environment('b')

    const legacy = environment('legacy')

    legacy.CLOUDSDK_CONFIG = join(legacy.HOME, '.config/gcloud')
    legacy.GH_CONFIG_DIR = join(legacy.HOME, '.config/gh')
    for (const env of [b, a, legacy]) {
      const effectiveEnv =
        env === legacy
          ? Object.fromEntries(
              Object.entries(env).filter(
                ([key]) =>
                  ![
                    'NUPHOS_SESSION_HOME',
                    'NUPHOS_SESSION_ID',
                    'CLOUDSDK_CONFIG',
                    'GH_CONFIG_DIR',
                    'GIT_CONFIG_GLOBAL',
                  ].includes(key),
              ),
            )
          : env

      execFileSync('bash', [join(skills, 'gcloud/scripts/setup-credentials.sh'), team, 'project'], {
        env: effectiveEnv,
        stdio: 'pipe',
      })

      // Seed a stale github.com token and verify team setup replaces it with the session's downscoped token (never using the shared keychain).
      mkdirSync(env.GH_CONFIG_DIR, { recursive: true })
      writeFileSync(
        join(env.GH_CONFIG_DIR, 'hosts.yml'),
        'github.com:\n    oauth_token: stale-token\n',
      )
      const ghResult = spawnSync(
        'bash',
        [join(skills, 'github/scripts/setup-credentials.sh'), team, '123'],
        { env: effectiveEnv, encoding: 'utf8', stdio: 'pipe' },
      )

      expect(ghResult.status).toBe(0)
      expect(readFileSync(join(env.GH_CONFIG_DIR, 'hosts.yml'), 'utf8')).not.toContain(
        'stale-token',
      )
      expect(readFileSync(join(env.GH_CONFIG_DIR, 'hosts.yml'), 'utf8')).toContain(
        `github-${env.TEST_ACCOUNT}`,
      )

      // Personal flow purges github.com without touching session isolation and points to server-side proxies (MEP-900).
      const personalResult = spawnSync(
        'bash',
        [join(skills, 'github/scripts/setup-credentials.sh'), team, 'personal'],
        { env: effectiveEnv, encoding: 'utf8', stdio: 'pipe' },
      )

      expect(personalResult.status).not.toBe(0)
      expect(personalResult.stderr).toContain('personal-credentials/github/write')
      expect(readFileSync(join(env.GH_CONFIG_DIR, 'hosts.yml'), 'utf8')).not.toContain(
        `github-${env.TEST_ACCOUNT}`,
      )
    }
    for (const env of [b, a, legacy]) {
      const active = readFileSync(join(env.CLOUDSDK_CONFIG, 'active_config'), 'utf8')
      const config = readFileSync(
        join(env.CLOUDSDK_CONFIG, 'configurations', `config_${active}`),
        'utf8',
      )

      expect(config).toContain(`account = ${env.TEST_ACCOUNT}@example.invalid`)
      expect(config).toContain(`project = project-${env.TEST_ACCOUNT}`)
      expect(statSync(join(env.GH_CONFIG_DIR, 'hosts.yml')).mode & 0o777).toBe(0o600)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('GitHub write-auth.py writes downscoped team tokens, purges github.com preserving other hosts, and refuses personal tokens (MEP-900)', () => {
  const root = mkdtempSync(join(tmpdir(), 'nuphos-gh-auth-'))
  const target = join(root, 'hosts.yml')
  const purge = () =>
    execFileSync('python3', [join(skills, 'github/scripts/write-auth.py'), '--purge', root], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })
  const attemptWrite = (payload: Record<string, unknown>) =>
    spawnSync('python3', [join(skills, 'github/scripts/write-auth.py'), root], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    })

  try {
    const other =
      'enterprise.example.invalid:\n    user: enterprise-bot\n    oauth_token: enterprise-synthetic\n'

    writeFileSync(target, `github.com:\n    oauth_token: old\n${other}`)
    const ok = attemptWrite({ token: 'ghs_downscoped_team', actor: { kind: 'team' } })

    expect(ok.status).toBe(0)
    expect(readFileSync(target, 'utf8')).toContain(other)
    expect(readFileSync(target, 'utf8')).toContain('ghs_downscoped_team')
    expect(readFileSync(target, 'utf8')).not.toContain('old')
    expect(statSync(target).mode & 0o777).toBe(0o600)

    purge()
    expect(readFileSync(target, 'utf8')).toContain(other)
    expect(readFileSync(target, 'utf8')).not.toContain('ghs_downscoped_team')
    expect(statSync(target).mode & 0o777).toBe(0o600)

    const blocked = attemptWrite({
      token: 'ghu_personal_should_never_persist',
      actor: { kind: 'personal' },
    })

    expect(blocked.status).not.toBe(0)
    expect(readFileSync(target, 'utf8')).not.toContain('ghu_personal_should_never_persist')
    expect(readFileSync(target, 'utf8')).toContain(other)

    writeFileSync(
      target,
      JSON.stringify({
        'github.com': { oauth_token: 'old-json' },
        'enterprise.example.invalid': { oauth_token: 'enterprise-synthetic' },
      }),
    )
    purge()
    const parsed = JSON.parse(readFileSync(target, 'utf8'))

    expect(parsed['github.com']).toBeUndefined()
    expect(parsed['enterprise.example.invalid'].oauth_token).toBe('enterprise-synthetic')

    writeFileSync(target, 'unsupported: [custom-format]\n')
    expect(() => purge()).toThrow()
    expect(readFileSync(target, 'utf8')).toBe('unsupported: [custom-format]\n')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
