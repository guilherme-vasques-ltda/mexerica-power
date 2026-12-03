import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { describe, expect, test } from 'bun:test'

const skills = join(import.meta.dir, '../lib/agent/builtin-skills/skills')
const env = { PATH: '/usr/bin:/bin', NUPHOS_TOKEN: 'fixture' }

describe.each(['unset', 'empty'] as const)('skill backend URL %s', (state) => {
  const runtimeEnv = state === 'empty' ? { ...env, NUPHOS_BACKEND_URL: '' } : env

  test('Linear rejects missing configuration before curl', () => {
    const script = join(skills, 'linear/scripts/setup-credentials.sh')
    const result = spawnSync(
      '/bin/bash',
      [
        '-c',
        'curl() { echo TRANSPORT_CALLED >&2; return 99; }; export -f curl; exec bash "$@"',
        '_',
        script,
        'team',
        'personal',
      ],
      { env: runtimeEnv, encoding: 'utf8' },
    )

    expect(result.error).toBeUndefined()
    expect(result.status).not.toBe(0)
    expect(result.stderr).not.toContain('TRANSPORT_CALLED')
    expect(result.stderr).toContain('NUPHOS_BACKEND_URL')
  })

  test('Firebase rejects missing configuration before opening a connection', () => {
    const script = join(skills, 'firebase/scripts/inspect.py')
    const result = spawnSync(
      '/usr/bin/python3',
      [
        '-c',
        [
          'import runpy, sys, urllib.request',
          'def blocked(*args, **kwargs):',
          '    raise AssertionError("TRANSPORT_CALLED")',
          'urllib.request.OpenerDirector.open = blocked',
          'sys.argv = sys.argv[1:]',
          'runpy.run_path(sys.argv[0], run_name="__main__")',
        ].join('\n'),
        script,
        'team',
        'project',
        'service-account',
        'project',
      ],
      { env: runtimeEnv, encoding: 'utf8' },
    )

    expect(result.error).toBeUndefined()
    expect(result.status).not.toBe(0)
    expect(result.stderr).not.toContain('TRANSPORT_CALLED')
    expect(result.stderr).toContain('NUPHOS_BACKEND_URL')
  })

  test('Discord rejects missing configuration before reading the credential or running curl', () => {
    const bundle = mkdtempSync(join(tmpdir(), 'skill-backend-url-'))
    const script = 'discord/scripts/discord-api.sh'
    const readMarker = join(bundle, 'credential-read')

    try {
      for (const path of [script, '_runtime/scripts/nuphos-api.sh']) {
        const file = join(bundle, path)

        mkdirSync(dirname(file), { recursive: true })
        copyFileSync(join(skills, path), file)
        chmodSync(file, 0o755)
      }
      const claim = Buffer.from(JSON.stringify({ ori: 'https://backend.invalid' })).toString(
        'base64url',
      )
      const fixture = `header.${claim}.signature`
      const result = spawnSync(
        '/bin/bash',
        [
          '-c',
          'cat() { : > "$READ_MARKER"; printf "%s" "$NUPHOS_TOKEN"; }; curl() { echo TRANSPORT_CALLED >&2; printf 204; }; export -f cat curl; exec /bin/bash "$@"',
          '_',
          join(bundle, script),
          'team',
          'GET',
        ],
        {
          env: {
            ...runtimeEnv,
            NUPHOS_TOKEN: fixture,
            OPENAB_CREDENTIALS_DIR: bundle,
            READ_MARKER: readMarker,
          },
          encoding: 'utf8',
        },
      )

      expect(result.error).toBeUndefined()
      expect(result.stderr).not.toContain('TRANSPORT_CALLED')
      expect(existsSync(readMarker)).toBe(false)
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('NUPHOS_BACKEND_URL')
      expect(result.stderr).not.toContain(fixture)
      expect(result.stdout).toBe('')
    } finally {
      rmSync(bundle, { recursive: true, force: true })
    }
  })
})
