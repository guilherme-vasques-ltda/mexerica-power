// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { findAgentCli, storeCli } from './agent-cli-find.ts'
import { loadLocatedClis, locateCliByHand } from './agent-cli-located.ts'

const nowhere = { PATH: '', HOME: '/nonexistent' }
const tool = (dir: string, script: string) => {
  const file = path.join(dir, 'my-mcode')

  writeFileSync(file, script)
  chmodSync(file, 0o755)

  return file
}

const skip = process.platform === 'win32'

// MiniMax's CLI: a common one may already be installed on the computer running the test.
test('a CLI picked by hand is found, also after a restart', { skip }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'located-'))
  const picked = tool(dir, '#!/bin/sh\necho 1.5.28\n')

  assert.equal(findAgentCli('minimax', nowhere), null)
  await locateCliByHand(dir, 'minimax', picked)
  assert.equal(findAgentCli('minimax', nowhere), picked)
  delete storeCli.minimax
  loadLocatedClis(dir)
  assert.equal(findAgentCli('minimax', nowhere), picked)
  delete storeCli.minimax
})

test('a file that does not run as a CLI is not kept', { skip }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'located-'))
  const picked = tool(dir, '#!/bin/sh\nexit 1\n')

  await assert.rejects(locateCliByHand(dir, 'minimax', picked))
  assert.equal(findAgentCli('minimax', nowhere), null)
})
