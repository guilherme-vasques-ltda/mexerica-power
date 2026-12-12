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
const missingEnvironments: Record<string, string>[] = [
  {},
  { NUPHOS_BACKEND_URL: '', NUPHOS_API_URL: '', NUPHOS_TOKEN: '' },
]

function run(provider: string, env: Record<string, string> = {}) {
  const args =
    provider === 'google-workspace' || provider === 'microsoft-365'
      ? [team, 'GMAIL_FIXTURE', '{}']
      : [team, binding, `${provider.toUpperCase()}_FIXTURE`]

  return Bun.spawnSync(
    [
      'bash',
      join(import.meta.dir, '../lib/agent/builtin-skills/skills', provider, 'scripts/composio.sh'),
      ...args,
    ],
    {
      env: { PATH: `${stub}:${process.env.PATH}`, NUPHOS_TOKEN: 'fixture', ...env },
      stdin: Buffer.from('{}'),
    },
  )
}

test.each(['canva', 'figma', 'google-workspace', 'microsoft-365', 'supabase', 'trello', 'vercel'])(
  '%s requires an explicit server before using curl',
  (provider) => {
    for (const env of missingEnvironments) {
      const missing = run(provider, env)

      expect(missing.exitCode).toBe(1)
      expect(missing.stdout.toString()).toBe('')
      expect(missing.stderr.toString()).toContain('Set NUPHOS_BACKEND_URL or NUPHOS_API_URL')
    }

    const destination = 'https://backend.example.test'
    const route =
      provider === 'google-workspace' || provider === 'microsoft-365'
        ? 'composio'
        : `${provider}-integrations/${binding}`

    for (const addresses of [
      { NUPHOS_BACKEND_URL: `${destination}/`, NUPHOS_API_URL: 'https://ignored.example.test' },
      { NUPHOS_BACKEND_URL: '', NUPHOS_API_URL: destination },
    ]) {
      const configured = run(provider, addresses)

      expect(configured.exitCode).toBe(0)
      expect(configured.stdout.toString().trim()).toBe(
        `${destination}/teams/${team}/${route}/execute`,
      )
    }
  },
)
