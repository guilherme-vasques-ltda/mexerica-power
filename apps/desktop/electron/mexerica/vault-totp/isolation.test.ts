import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

// What the one-time code code may never reach (MEP-804): the masks and the files a Bot's runtime
// reads, the clipboard, logs and telemetry, and the legacy Vault's open and materialize paths.
const HERE = import.meta.dirname
const DESKTOP = join(HERE, '..', '..', '..')
const SOURCES = [
  ...readdirSync(HERE)
    .filter((name) => name.endsWith('.ts') && !name.includes('.test.'))
    .map((name) => join(HERE, name)),
  join(DESKTOP, 'electron', 'vault', 'totp.ts'),
]
const FORBIDDEN = [
  /vault-masks/u,
  /vault-requests/u,
  /vault-token/u,
  /openedVaultValue|rememberVaultValue|getItem/u,
  /\bclipboard\b/u,
  /posthog|electron-log|captureMainException|logEvent/u,
  /console\./u,
  /writeFile|appendFile|createWriteStream/u,
]

test('no one-time code source touches masks, files, clipboard, logs or telemetry', () => {
  const found = SOURCES.flatMap((path) => {
    const source = readFileSync(path, 'utf8')

    return FORBIDDEN.filter((pattern) => pattern.test(source)).map(
      (pattern) => `${path.slice(DESKTOP.length)}: ${String(pattern)}`,
    )
  })

  assert.deepEqual(found, [])
})

test('the renderer and the runtime never import the code core or the key store', () => {
  const roots = [join(DESKTOP, 'src'), join(DESKTOP, '..', 'runtime')]
  const found = roots.flatMap((root) =>
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(ts|tsx|mjs|js)$/u.test(entry.name))
      .filter((entry) => !entry.parentPath.includes('node_modules'))
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((path) => {
        const source = readFileSync(path, 'utf8')

        return /vault\/totp|vault-totp\//u.test(source) && !path.endsWith('.test.tsx')
      }),
  )

  assert.deepEqual(found, [])
})

test('the Vault window preload has no channel that sends a setup link', () => {
  const preload = readFileSync(
    join(DESKTOP, 'electron', 'mexerica', 'vault-entries', 'preload.ts'),
    'utf8',
  )

  assert.ok(preload.includes('vaultTotp:setup'))
  assert.ok(!preload.includes('vaultTotp:setupSave'))
  assert.ok(!/totpUri|totpSecret/u.test(preload))
})
