import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { moduleFiles } from './mexerica/module-files.mjs'

const image = fileURLToPath(new URL('../../runtime/image', import.meta.url))

test('the Pi sign-in opens with only the files staged beside it', async (t) => {
  const out = mkdtempSync(join(tmpdir(), 'pi-sign-in-'))

  t.after(() => rmSync(out, { recursive: true, force: true }))
  const files = [...moduleFiles(image, 'pi-login.mjs')]

  for (const file of files) cpSync(join(image, file), join(out, file))
  const { runPiLogin } = await import(pathToFileURL(join(out, 'pi-login.mjs')).href)

  assert.equal(typeof runPiLogin, 'function')
  assert.ok(files.includes('mexerica/pi-turn-profile.mjs'))
  assert.match(
    readFileSync(new URL('prepare.mjs', import.meta.url), 'utf8'),
    /of moduleFiles\(RUNTIME_DIR, 'pi-login\.mjs'\)/u,
  )
})
