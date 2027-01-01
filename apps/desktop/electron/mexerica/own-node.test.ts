import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { ownNodeEnv } from './own-node.ts'

const posix =
  process.platform === 'win32' ? 'cmd.exe and the real app prove this on Windows' : false

test(
  'a computer without Node runs a script, arguments and exit code included',
  { skip: posix },
  (t) => {
    const home = mkdtempSync(path.join(tmpdir(), 'own node é-'))

    t.after(() => rmSync(home, { recursive: true, force: true }))
    const env = ownNodeEnv(process.execPath, '/first', home)
    const say = 'console.log(process.env.ELECTRON_RUN_AS_NODE, process.argv[1])'
    const out = execFileSync('/bin/sh', ['-c', `node -e '${say}' "a b"`], { env, encoding: 'utf8' })

    assert.equal(out, '1 a b\n')
    // After everything the person has.
    assert.match(env.PATH!, /^\/first:/u)
  },
)
