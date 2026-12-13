import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { readVpsVault } from './vps-vault.ts'

const identity = { owner: 'owner', device: 'box', server: 'https://example.invalid' }

test(
  'Box vault replies use only an owner-private socket',
  {
    skip: process.platform !== 'linux' || !process.getuid?.(),
  },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'box-vault-'))
    const cli = join(root, 'fixture.mjs')
    const alias = `${root}-alias`

    t.after(() => {
      rmSync(alias, { force: true })
      rmSync(root, { recursive: true, force: true })
    })
    writeFileSync(
      cli,
      `#!${process.execPath}
import { readFileSync, statSync } from 'node:fs'
import { createConnection } from 'node:net'
import { join } from 'node:path'
const { box_dir, socket, challenge } = JSON.parse(readFileSync(0, 'utf8'))
const file = join(box_dir, socket)
if ((statSync(file).mode & 0o777) !== 0o600) process.exit(1)
createConnection(file).end(JSON.stringify({
  challenge, offer: { kind: 'managed', model: 'test', revision: 'a'.repeat(64) },
}))
`,
      { mode: 0o700 },
    )
    const read = readVpsVault(cli, root, identity, root)

    assert.equal((await read()).model, 'test')
    assert.deepEqual(readdirSync(root), ['fixture.mjs'])
    symlinkSync(root, alias)
    await assert.rejects(readVpsVault(cli, root, identity, alias)())
    chmodSync(root, 0o755)
    await assert.rejects(read())
    await assert.rejects(readVpsVault(cli, root, identity, '')())
  },
)
