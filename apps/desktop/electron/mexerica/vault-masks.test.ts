import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import {
  VAULT_FILE_TTL_MS,
  maskVaultValues,
  openedVaultValue,
  vaultMasksFile,
  vaultTempDir,
} from './vault-masks.ts'

// Built at run time, so no scanner reads a key shape in this file.
const value = ['Qz8', 'Lm2Xv9', 'Rt4Kp7Wn1', 'Bs6Hj3Yd5', 'Fc0Gu'].join('')

test('an opened value is masked in local output, and its file goes after a while', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const file = path.join(vaultTempDir(), 'me.BOAT_API_KEY')

  writeFileSync(file, value, { mode: 0o600 })
  assert.equal(maskVaultValues(`token ${value}`), `token ${value}`)
  openedVaultValue(file, 'BOAT_API_KEY', value)
  assert.equal(maskVaultValues(`token ${value}`), 'token [vault:BOAT_API_KEY]')
  assert.equal(path.dirname(vaultMasksFile()), vaultTempDir())
  t.mock.timers.tick(VAULT_FILE_TTL_MS - 1)
  assert.equal(existsSync(file), true)
  t.mock.timers.tick(1)
  assert.equal(existsSync(file), false)
})

test('local_exec returns an opened value masked, with the exit code it had', async () => {
  const { runLocalCommand } = await import('../agent/local-exec.ts')
  const file = path.join(vaultTempDir(), 'me.OTHER_KEY')
  const other = ['Wd4', 'Kx7Pq2', 'Nm5Tr8Vb', 'Lc3Hy6Gz', '1Js'].join('')

  writeFileSync(file, other, { mode: 0o600 })
  openedVaultValue(file, 'OTHER_KEY', other)
  const command =
    process.platform === 'win32'
      ? `type "${file}" & echo. & type "${file}" 1>&2 & exit /b 3`
      : `cat '${file}'; echo; cat '${file}' >&2; exit 3`
  const result = await runLocalCommand(command)

  assert.equal(result.stdout.trim(), '[vault:OTHER_KEY]')
  assert.equal(result.stderr.trim(), '[vault:OTHER_KEY]')
  assert.equal(result.exitCode, 3)
})
