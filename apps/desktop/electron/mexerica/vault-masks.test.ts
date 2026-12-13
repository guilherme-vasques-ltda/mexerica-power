import assert from 'node:assert/strict'
import { existsSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { LocalUploadStream } from '../main/local-runtime/upload-stream.ts'

import {
  VAULT_FILE_TTL_MS,
  isOpenedVaultFile,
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

test('opening the item again counts its 10 minutes from then', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const file = path.join(vaultTempDir(), 'me.AGAIN_KEY')
  const again = ['Ry5', 'Tm8Kc1', 'Vb4Nq7Xz', 'Hd2Jf6Lp', '3Ws'].join('')

  writeFileSync(file, again, { mode: 0o600 })
  openedVaultValue(file, 'AGAIN_KEY', again)
  t.mock.timers.tick(9 * 60_000)
  openedVaultValue(file, 'AGAIN_KEY', again)
  t.mock.timers.tick(VAULT_FILE_TTL_MS - 1)
  assert.equal(existsSync(file), true)
  t.mock.timers.tick(1)
  assert.equal(existsSync(file), false)
})

test("an opened value's file is never uploaded, not even through a link", async (t) => {
  const file = path.join(vaultTempDir(), 'me.UPLOAD_KEY')
  const link = path.join(os.tmpdir(), `vault-link-${String(process.pid)}`)

  writeFileSync(file, 'x'.repeat(16), { mode: 0o600 })
  t.after(() => rmSync(link, { force: true }))
  assert.equal(isOpenedVaultFile(file), true)
  if (process.platform !== 'win32') {
    symlinkSync(file, link)
    assert.equal(isOpenedVaultFile(link), true)
  }
  assert.equal(isOpenedVaultFile(path.join(os.tmpdir())), false)
  let uploads = 0
  const stream = new LocalUploadStream(() => {
    uploads++

    return Promise.reject(new Error('uploaded'))
  })
  const messages: unknown[] = []

  stream.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
  await new Promise<void>((resolve) => setImmediate(resolve))
  stream.send(JSON.stringify({ path: file }))
  while (stream.readyState !== 3) await new Promise<void>((resolve) => setImmediate(resolve))
  assert.deepEqual(messages, [{ t: 'error', error: 'vault_file' }])
  assert.equal(uploads, 0)
})
