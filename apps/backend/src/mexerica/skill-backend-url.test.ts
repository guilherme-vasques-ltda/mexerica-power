import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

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
})
