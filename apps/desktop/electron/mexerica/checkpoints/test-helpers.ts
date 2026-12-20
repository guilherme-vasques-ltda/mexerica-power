// Shared by the checkpoint tests: a real temporary folder and its vault.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type { Folder } from './types.ts'

export function sandbox() {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mexerica-checkpoints-')))
  const root = path.join(dir, 'project')
  const base = path.join(dir, 'data', 'mexerica', 'checkpoints')
  const vault = path.join(base, 'a'.repeat(32), 'b'.repeat(32))

  mkdirSync(root, { recursive: true })
  const write = (rel: string, data: string | Buffer) => {
    const file = path.join(root, ...rel.split('/'))

    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, data)

    return file
  }
  const folder: Folder = { root, identity: 'identity', vault }

  return {
    dir,
    root,
    base,
    vault,
    folder,
    write,
    done: () => rmSync(dir, { recursive: true, force: true }),
  }
}
