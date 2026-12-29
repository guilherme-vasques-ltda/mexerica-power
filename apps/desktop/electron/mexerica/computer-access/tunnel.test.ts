import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { cliAccess } from './tunnel.ts'

test('the CLI host runs commands but offers no terminal, which needs a Desktop window', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cli-access-'))
  const status = () => ({ agents: {} }) as never
  const access = cliAccess([status, undefined], dir, dir, () => undefined)

  assert.equal(typeof access.connectExec, 'function')
  assert.equal('connectTerminal' in access, false)
})
