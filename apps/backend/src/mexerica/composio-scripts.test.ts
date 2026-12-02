import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, expect, test } from 'bun:test'

const stub = mkdtempSync(join(tmpdir(), 'mexerica-composio-'))
const curl = join(stub, 'curl')

writeFileSync(curl, '#!/bin/bash\nprintf "%s" "${@: -1}"\n')
chmodSync(curl, 0o700)
afterAll(() => rmSync(stub, { force: true, recursive: true }))

const team = 'a'.repeat(24)
const binding = 'b'.repeat(24)

function run(provider: string, addresses: Record<string, string> = {}) {
  return Bun.spawnSync(
    [
      'bash',
      join(import.meta.dir, '../lib/agent/builtin-skills/skills', provider, 'scripts/composio.sh'),
      team,
      binding,
      `${provider.toUpperCase()}_FIXTURE`,
    ],
    {
      env: { PATH: `${stub}:${process.env.PATH}`, NUPHOS_TOKEN: 'fixture', ...addresses },
      stdin: Buffer.from('{}'),
    },
  )
}

test.each(['supabase', 'vercel'])(
  '%s requires an explicit server before using curl',
  (provider) => {
    const missing = run(provider)

    expect(missing.exitCode).toBe(1)
    expect(missing.stdout.toString()).toBe('')
    expect(missing.stderr.toString()).toContain('Set NUPHOS_BACKEND_URL or NUPHOS_API_URL')

    const destination = 'https://backend.example.test'

    for (const addresses of [
      { NUPHOS_BACKEND_URL: `${destination}/`, NUPHOS_API_URL: 'https://ignored.example.test' },
      { NUPHOS_BACKEND_URL: '', NUPHOS_API_URL: destination },
    ]) {
      const configured = run(provider, addresses)

      expect(configured.exitCode).toBe(0)
      expect(configured.stdout.toString().trim()).toBe(
        `${destination}/teams/${team}/${provider}-integrations/${binding}/execute`,
      )
    }
  },
)
